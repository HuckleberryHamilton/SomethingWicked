#!/usr/bin/env bash
# Pull the branch; if it moved, test and build it, restart the game, and check
# it came up. If anything fails, put the last good version back.
# Runs every minute from wicked-update.timer. By hand:  sudo LINUXSERV/update.sh [--force]
#
# Everything lives inside main() on purpose: this file gets replaced by the
# very update it is applying, and bash must not read the new bytes mid-run.
set -uo pipefail

main() {
  local force=0
  [ "${1:-}" = "--force" ] && force=1

  local conf="${WICKED_CONF:-/etc/somethingwicked/wicked.env}"
  [ -r "$conf" ] || { echo "update: cannot read $conf" >&2; return 2; }
  set -a
  # shellcheck disable=SC1090
  . "$conf"
  set +a

  local app="${APP_DIR:-/opt/somethingwicked}"
  local state="${STATE_DIR:-/var/lib/somethingwicked}/state"
  local branch="${WICKED_BRANCH:-main}"
  local port="${PORT:-8080}"
  local who="${WICKED_USER-wicked}"                  # empty = run as the current user (self-test)
  local restart="${RESTART_CMD:-systemctl restart wicked}"
  local url="http://127.0.0.1:$port/healthz"

  mkdir -p "$state"
  exec 9>"$state/update.lock"
  flock -n 9 || { echo "update: another update is running"; return 0; }

  as_app() { if [ -n "$who" ] && [ "$(id -un)" != "$who" ]; then runuser -u "$who" -- env HOME="${STATE_DIR:-/var/lib/somethingwicked}" "$@"; else "$@"; fi; }
  say() { local line; line="$(date '+%F %T') $*"; echo "$line"; echo "$line" >> "$state/update.log"; tail -n 300 "$state/update.log" > "$state/update.log.tmp" && mv "$state/update.log.tmp" "$state/update.log"; }

  cd "$app" || return 2

  local cur new bad
  cur="$(as_app git rev-parse HEAD)" || return 2
  as_app git fetch --quiet origin "$branch" || { echo "update: fetch failed (network?)" >&2; return 0; }
  new="$(as_app git rev-parse FETCH_HEAD)" || return 2
  bad="$(cat "$state/bad-commit" 2>/dev/null || true)"

  if [ "$new" = "$cur" ] && [ "$force" = 0 ]; then return 0; fi
  if [ "$new" = "$bad" ] && [ "$force" = 0 ]; then return 0; fi    # already failed once; wait for a new push

  say "update: ${cur:0:7} -> ${new:0:7} ($branch)"

  rollback() {
    say "update: FAILED at $1. Putting ${cur:0:7} back."
    echo "$new" > "$state/bad-commit"
    as_app git reset --quiet --hard "$cur"
    as_app node tools/build.js > /dev/null 2>&1
    if [ "$2" = restart ]; then
      # shellcheck disable=SC2086
      $restart 9>&-
      wait_healthy || say "update: WARNING the old version did not come back either. Run LINUXSERV/status.sh"
    fi
  }

  wait_healthy() {
    local body want got
    for _ in $(seq 1 30); do
      if body="$(curl -fsS --max-time 2 "$url" 2>/dev/null)"; then
        want="$(sed -n 's/.*"build":"\([^"]*\)".*/\1/p' "$app/dist/build.json" 2>/dev/null | head -n1)"
        got="$(printf '%s' "$body" | sed -n 's/.*"build":"\([^"]*\)".*/\1/p' | head -n1)"
        [ -z "$want" ] || [ "$want" = "$got" ] && return 0
      fi
      sleep 1
    done
    return 1
  }

  as_app git reset --quiet --hard "$new" || { rollback "git reset" no; return 1; }
  as_app node tools/build.js > "$state/build.log" 2>&1 || { rollback "build (see $state/build.log)" no; return 1; }
  if [ "${SKIP_TESTS:-0}" != 1 ]; then
    as_app node --test "test/**/*.test.js" > "$state/test.log" 2>&1 || { rollback "tests (see $state/test.log)" no; return 1; }
  fi

  # keep the service files in step with the repo
  if [ -d "$app/LINUXSERV/systemd" ] && [ -z "${SKIP_UNITS:-}" ]; then
    local changed=0 f
    for f in "$app"/LINUXSERV/systemd/*; do
      cmp -s "$f" "/etc/systemd/system/$(basename "$f")" || { install -m 644 "$f" "/etc/systemd/system/$(basename "$f")"; changed=1; }
    done
    [ "$changed" = 1 ] && systemctl daemon-reload
  fi

  # fd 9 is the update lock; the restarted game must not inherit it
  # shellcheck disable=SC2086
  $restart 9>&- || { rollback "restart" restart; return 1; }
  if ! wait_healthy; then rollback "health check" restart; return 1; fi

  echo "$new" > "$state/last-good"
  rm -f "$state/bad-commit"
  say "update: OK now running ${new:0:7}"
  return 0
}

main "$@"; exit $?
