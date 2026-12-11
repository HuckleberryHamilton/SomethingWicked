#!/usr/bin/env bash
# Pull the branch; if it moved, build and test the new version on the side
# while the game keeps running, then put it live:
#   - a change only to what the browser loads (client/, web/) goes live with
#     no restart at all: open pages are offered "Reload";
#   - a change to the server or the simulation restarts the game: it saves,
#     players are told, and they reconnect by themselves a second or two later;
#   - a change the saves cannot survive (SAVE_FORMAT) is held back, and the
#     old version keeps running until someone runs reset-valley.sh on purpose.
# If anything fails, the last good version stays (or is put back).
# Runs every minute from wicked-update.timer. By hand:  sudo LINUXSERV/update.sh [--force]
# --force always restarts, even if nothing changed.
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
  local data="${DATA_DIR:-${STATE_DIR:-/var/lib/somethingwicked}/data}"
  local branch="${WICKED_BRANCH:-main}"
  local port="${PORT:-8080}"
  local who="${WICKED_USER-wicked}"                  # empty = run as the current user (self-test)
  local restart="${RESTART_CMD:-systemctl restart wicked}"
  local url="http://127.0.0.1:$port/healthz"
  local stage="$state/stage"

  mkdir -p "$state"
  exec 9>"$state/update.lock"
  flock -n 9 || { echo "update: another update is running"; return 0; }

  as_app() { if [ -n "$who" ] && [ "$(id -un)" != "$who" ]; then runuser -u "$who" -- env HOME="${STATE_DIR:-/var/lib/somethingwicked}" "$@"; else "$@"; fi; }
  say() { local line; line="$(date '+%F %T') $*"; echo "$line"; echo "$line" >> "$state/update.log"; tail -n 300 "$state/update.log" > "$state/update.log.tmp" && mv "$state/update.log.tmp" "$state/update.log"; }
  field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^\",}]*\)\"\{0,1\}[,}].*/\1/p" | head -n1; }
  unstage() { as_app git -C "$app" worktree remove --force "$stage" >/dev/null 2>&1; rm -rf "$stage"; as_app git -C "$app" worktree prune >/dev/null 2>&1; }

  cd "$app" || return 2

  local cur new bad held
  cur="$(as_app git rev-parse HEAD)" || return 2
  as_app git fetch --quiet origin "$branch" || { echo "update: fetch failed (network?)" >&2; return 0; }
  new="$(as_app git rev-parse FETCH_HEAD)" || return 2
  bad="$(cat "$state/bad-commit" 2>/dev/null || true)"
  held="$(cut -d' ' -f1 "$state/held-commit" 2>/dev/null || true)"

  if [ "$new" = "$cur" ] && [ "$force" = 0 ]; then return 0; fi
  if { [ "$new" = "$bad" ] || [ "$new" = "$held" ]; } && [ "$force" = 0 ]; then return 0; fi    # wait for a new push

  say "update: ${cur:0:7} -> ${new:0:7} ($branch)"

  # 1. build and test the new version beside the live one. The game keeps
  #    serving the old files the whole time, so nobody sees a half-done update.
  unstage
  as_app git -C "$app" worktree add --detach --force "$stage" "$new" > "$state/build.log" 2>&1 \
    || { say "update: FAILED to check out ${new:0:7} (see $state/build.log)"; return 1; }
  if ! (cd "$stage" && as_app node tools/build.js >> "$state/build.log" 2>&1); then
    say "update: FAILED at build (see $state/build.log). Still running ${cur:0:7}."; echo "$new" > "$state/bad-commit"; unstage; return 1
  fi
  if [ "${SKIP_TESTS:-0}" != 1 ]; then
    if ! (cd "$stage" && as_app node --test "test/**/*.test.js" > "$state/test.log" 2>&1); then
      say "update: FAILED at tests (see $state/test.log). Still running ${cur:0:7}."; echo "$new" > "$state/bad-commit"; unstage; return 1
    fi
  fi
  # 2. can the new version read the saves? (read-only check)
  local check
  if [ -f "$stage/tools/check-saves.js" ]; then
    check="$(cd "$stage" && as_app env DATA_DIR="$data" node tools/check-saves.js 2>&1)"
    if [ $? = 3 ]; then
      say "update: HELD ${new:0:7}: it changes the save format. Still running ${cur:0:7}. A full reset is needed: sudo bash $app/LINUXSERV/reset-valley.sh"
      echo "$new $check" > "$state/held-commit"
      unstage; return 1
    fi
  fi
  # 3. restart, or just swap the files in?
  local plan=restart
  if [ "$force" = 0 ] && [ -f "$stage/tools/deploy-plan.js" ]; then
    plan="$(cd "$stage" && as_app node tools/deploy-plan.js "$cur" "$new" 2>>"$state/build.log" || echo restart)"
  fi
  unstage

  local before_pid=""
  before_pid="$(curl -fsS --max-time 2 "$url" 2>/dev/null | field pid)"
  # no healthy server to keep: start one
  [ -z "$before_pid" ] && plan=restart

  rollback() {
    say "update: FAILED at $1. Putting ${cur:0:7} back."
    echo "$new" > "$state/bad-commit"
    as_app git reset --quiet --hard "$cur"
    as_app node tools/build.js > /dev/null 2>&1
    if [ "$2" = restart ]; then
      # shellcheck disable=SC2086
      $restart 9>&-
      wait_healthy "" || say "update: WARNING the old version did not come back either. Run LINUXSERV/status.sh"
    fi
  }

  # healthy, serving the build in dist/, and (after a restart) a new process
  wait_healthy() {
    local old_pid="$1" body want got pid
    for _ in $(seq 1 30); do
      if body="$(curl -fsS --max-time 2 "$url" 2>/dev/null)"; then
        want="$(field build < "$app/dist/build.json" 2>/dev/null)"
        got="$(printf '%s' "$body" | field build)"
        pid="$(printf '%s' "$body" | field pid)"
        if { [ -z "$want" ] || [ "$want" = "$got" ]; } && { [ -z "$old_pid" ] || [ "$pid" != "$old_pid" ]; }; then return 0; fi
      fi
      sleep 1
    done
    return 1
  }

  # 4. put it live
  as_app git reset --quiet --hard "$new" || { rollback "git reset" no; return 1; }
  as_app node tools/build.js > "$state/build.log" 2>&1 || { rollback "build (see $state/build.log)" no; return 1; }

  # keep the service files in step with the repo
  if [ -d "$app/LINUXSERV/systemd" ] && [ -z "${SKIP_UNITS:-}" ]; then
    local changed=0 f
    for f in "$app"/LINUXSERV/systemd/*; do
      cmp -s "$f" "/etc/systemd/system/$(basename "$f")" || { install -m 644 "$f" "/etc/systemd/system/$(basename "$f")"; changed=1; }
    done
    [ "$changed" = 1 ] && systemctl daemon-reload
  fi

  if [ "$plan" = reload ]; then
    # the running server picks up the new dist/ by itself; check it serves it
    if ! wait_healthy ""; then rollback "health check" restart; return 1; fi
    say "update: OK now running ${new:0:7} (page-only change: no restart, open pages are offered Reload)"
  else
    # fd 9 is the update lock; the restarted game must not inherit it
    # shellcheck disable=SC2086
    $restart 9>&- || { rollback "restart" restart; return 1; }
    if ! wait_healthy "$before_pid"; then rollback "health check" restart; return 1; fi
    say "update: OK now running ${new:0:7} (game restarted, saves kept)"
  fi

  echo "$new" > "$state/last-good"
  rm -f "$state/bad-commit" "$state/held-commit"
  return 0
}

main "$@"; exit $?
