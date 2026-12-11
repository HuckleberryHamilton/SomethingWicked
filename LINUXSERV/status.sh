#!/usr/bin/env bash
# One screen that says whether the game is healthy. No arguments.
# Run it as anyone; add sudo to also see recent log lines.
set -uo pipefail

conf="${WICKED_CONF:-/etc/somethingwicked/wicked.env}"
# shellcheck disable=SC1090
if [ -r "$conf" ]; then set -a; . "$conf"; set +a; fi
app="${APP_DIR:-/opt/somethingwicked}"
state="${STATE_DIR:-/var/lib/somethingwicked}"
port="${PORT:-8080}"
domain="${WICKED_DOMAIN:-}"

ok() { printf '  %-14s %s\n' "$1" "$2"; }
active() { systemctl is-active "$1" 2>/dev/null || true; }

echo "SomethingWicked status  ($(date '+%F %T'))"
echo

svc="$(active wicked)"
since="$(systemctl show wicked -p ActiveEnterTimestamp --value 2>/dev/null || true)"
ok "game server" "${svc:-unknown}${since:+  (since $since)}"
if systemctl list-unit-files caddy.service >/dev/null 2>&1 && systemctl cat caddy >/dev/null 2>&1; then
  ok "web (Caddy)" "$(active caddy)"
else
  ok "web (Caddy)" "not installed here (using a tunnel or other proxy?)"
fi
ok "auto-update" "timer $(active wicked-update.timer), next: $(systemctl list-timers wicked-update.timer --no-legend 2>/dev/null | awk '{print $1, $2}' | head -n1)"

health="$(curl -fsS --max-time 3 "http://127.0.0.1:$port/healthz" 2>/dev/null || true)"
if [ -n "$health" ]; then
  # shellcheck disable=SC2016
  summary="$(printf '%s' "$health" | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const h = JSON.parse(s);
      console.log(`${h.humans} players online, tick ${h.lastTickMs.toFixed(2)} ms (worst ${h.maxTickMs.toFixed(1)} ms, slow ticks ${h.slowTicks}), saves: ${h.store}, build ${h.build}`);
    });' 2>/dev/null || echo "$health")"
  ok "game" "$summary"
else
  ok "game" "NOT ANSWERING on 127.0.0.1:$port   (try: sudo journalctl -u wicked -n 30)"
fi

if [ -d "$app/.git" ]; then
  ok "version" "$(git -c safe.directory="$app" -C "$app" log -1 --format='%h  %s  (%cr)' 2>/dev/null) [${WICKED_BRANCH:-?}]"
fi
if [ -f "$state/state/update.log" ]; then
  ok "last update" "$(tail -n 1 "$state/state/update.log")"
fi
if [ -f "$state/state/bad-commit" ]; then
  ok "ATTENTION" "commit $(cut -c1-7 "$state/state/bad-commit") failed to deploy and was rolled back. See $state/state/test.log and build.log"
fi
if [ -f "$state/state/held-commit" ]; then
  ok "ATTENTION" "commit $(cut -c1-7 "$state/state/held-commit") changes the save format, so it was not deployed and the old version keeps running. When you are ready for a new valley: sudo bash $app/LINUXSERV/reset-valley.sh"
fi
if systemctl cat wicked-duckdns.timer >/dev/null 2>&1 && [ "$(active wicked-duckdns.timer)" = active ]; then
  ok "DuckDNS" "timer active, last result: $(journalctl -u wicked-duckdns -n 1 --no-pager -o cat 2>/dev/null | cut -c1-120 || echo 'run with sudo to see')"
fi

if [ -n "$domain" ]; then
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 6 "https://$domain/healthz" 2>/dev/null || true)"
  ok "public URL" "https://$domain/healthz -> ${code:-no answer}   (200 = reachable)"
fi

ok "disk" "saves $(du -sh "${DATA_DIR:-$state/data}" 2>/dev/null | cut -f1), free $(df -h --output=avail "$state" 2>/dev/null | tail -n1 | tr -d ' ')"
nb="$(find "$state/backups" -type f 2>/dev/null | wc -l)"
ok "backups" "$nb kept, newest: $(find "$state/backups" -type f -printf '%TY-%Tm-%Td %TH:%TM\n' 2>/dev/null | sort | tail -n1)"

echo
echo "Recent game log:"
journalctl -u wicked -n 8 --no-pager -o cat 2>/dev/null | cut -c1-160 || echo "  (run with sudo to see the log)"
