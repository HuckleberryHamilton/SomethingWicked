#!/usr/bin/env bash
# One-time install of the SomethingWicked server on a Debian or Ubuntu box.
# Safe to run again: it only fills in what is missing.
#
#   sudo ./LINUXSERV/setup.sh --domain play.example.com
#   sudo ./LINUXSERV/setup.sh --domain play.example.com --no-caddy     # behind a Cloudflare Tunnel
#   sudo ./LINUXSERV/setup.sh --domain yourgame.duckdns.org            # free DuckDNS name (also keeps it updated)
#
# Options:
#   --domain NAME   the address players will type (required)
#   --repo URL      git address to deploy from (default: this checkout's "origin")
#   --branch NAME   branch to follow (default: main)
#   --no-caddy      do not install the web front (a tunnel or your own proxy does HTTPS)
set -euo pipefail

APP_DIR=/opt/somethingwicked
STATE_DIR=/var/lib/somethingwicked
CONF_DIR=/etc/somethingwicked
CONF="$CONF_DIR/wicked.env"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DOMAIN="" REPO="" BRANCH="main" CADDY=1
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --branch) BRANCH="${2:-}"; shift 2 ;;
    --no-caddy) CADDY=0; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
done

# run a command as the service user (with a HOME it can write to)
as_wicked() { runuser -u wicked -- env HOME="$STATE_DIR" "$@"; }
step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run this with sudo."
[ -n "$DOMAIN" ] || die "Missing --domain. Example: sudo $0 --domain play.example.com"
case "$DOMAIN" in *://*|*/*|*" "*) die "--domain should be just the name, like play.example.com (no https://)";; esac
command -v apt-get >/dev/null || die "This script supports Debian and Ubuntu (it needs apt). On another system, follow LINUXSERV/README.md by hand."
[ -d /run/systemd/system ] || die "This machine is not running systemd, which the service files need."
if [ -z "$REPO" ]; then
  REPO="$(git -c safe.directory="$HERE" -C "$HERE" remote get-url origin 2>/dev/null || true)"
  [ -n "$REPO" ] || die "Could not tell which repo to deploy. Add --repo https://github.com/OWNER/SomethingWicked"
fi

# a free DuckDNS name: the box keeps it pointing here (needs the token in the settings file)
DUCK=""
case "$DOMAIN" in *.duckdns.org) DUCK="${DOMAIN%.duckdns.org}"; DUCK="${DUCK##*.}" ;; esac

# the service user has no SSH keys: turn git@github.com:owner/repo into the https address
REPO="${REPO/#git@github.com:/https://github.com/}"

step "Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg git util-linux >/dev/null

step "Node.js (needs 22.13 or newer for the built-in database)"
# the service starts "node" from the standard system path, so check there
node_ok() {
  local n
  for n in /usr/bin/node /usr/local/bin/node; do
    [ -x "$n" ] && "$n" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' && return 0
  done
  return 1
}
if node_ok; then
  echo "found $(/usr/bin/env node --version)"
else
  mkdir -p /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y -qq nodejs >/dev/null
  echo "installed $(/usr/bin/env node --version)"
fi
node_ok || die "Node is missing or older than 22.13 (found: $(/usr/bin/env node --version 2>/dev/null || echo none)). Remove old copies (nvm, old apt packages) and run again."

step "Service user and folders"
id wicked >/dev/null 2>&1 || useradd --system --home-dir "$STATE_DIR" --shell /usr/sbin/nologin wicked
mkdir -p "$STATE_DIR/data" "$STATE_DIR/backups" "$STATE_DIR/state" "$CONF_DIR" "$APP_DIR"
chown -R wicked:wicked "$STATE_DIR" "$APP_DIR"

step "Game code from $REPO ($BRANCH)"
if [ -d "$APP_DIR/.git" ]; then
  as_wicked git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
  as_wicked git -C "$APP_DIR" checkout --quiet -B "$BRANCH" FETCH_HEAD
else
  as_wicked git clone --quiet --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
chmod +x "$APP_DIR"/LINUXSERV/*.sh

step "Settings file $CONF"
if [ -f "$CONF" ]; then
  echo "already there: leaving it alone"
else
  sed -e "s|@DOMAIN@|$DOMAIN|g" -e "s|@REPO@|$REPO|g" -e "s|@BRANCH@|$BRANCH|g" -e "s|@DUCKDNS_DOMAIN@|$DUCK|g" "$APP_DIR/LINUXSERV/wicked.env.example" > "$CONF"
  chown root:wicked "$CONF"; chmod 640 "$CONF"
  echo "written (edit it later with: sudo nano $CONF)"
fi

step "First build"
as_wicked node "$APP_DIR/tools/build.js"
as_wicked git -C "$APP_DIR" rev-parse HEAD > "$STATE_DIR/state/last-good"

step "Services"
install -m 644 "$APP_DIR"/LINUXSERV/systemd/* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wicked.service wicked-update.timer wicked-backup.timer >/dev/null
systemctl restart wicked.service
if [ -n "$DUCK" ]; then
  systemctl enable --now wicked-duckdns.timer >/dev/null
  if grep -q '^DUCKDNS_TOKEN=your-' "$CONF" || ! grep -q '^DUCKDNS_TOKEN=' "$CONF"; then
    echo "DuckDNS updater is on, waiting for your token (see the end of this output)."
  else
    systemctl start wicked-duckdns.service || true
    echo "DuckDNS: $(journalctl -u wicked-duckdns -n 1 --no-pager -o cat 2>/dev/null)"
  fi
fi

if [ "$CADDY" = 1 ]; then
  step "Caddy (the web front: HTTPS certificates and the public port)"
  if ! command -v caddy >/dev/null 2>&1; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https >/dev/null
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -fsSL 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy >/dev/null
  fi
  if [ -f /etc/caddy/Caddyfile ] && ! grep -q "SomethingWicked" /etc/caddy/Caddyfile; then
    cp /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak-$(date +%s)"
  fi
  cat > /etc/caddy/Caddyfile <<CADDY
# SomethingWicked (written by LINUXSERV/setup.sh)
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:8080
}
CADDY
  systemctl enable --now caddy >/dev/null 2>&1 || true
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
    echo "firewall (ufw): opened 80 and 443"
  fi
else
  step "Skipping Caddy: point your tunnel or proxy at http://127.0.0.1:8080"
fi

step "Checking the game answers"
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:8080/healthz >/dev/null 2>&1; then up=1; break; fi
  sleep 1
done
[ "${up:-0}" = 1 ] || die "The game did not start. Look at: sudo journalctl -u wicked -n 40"

cat <<DONE

Installed. The game answers on this machine.

  Players open:     https://$DOMAIN
  Check on it:      sudo $APP_DIR/LINUXSERV/status.sh
  Settings:         sudo nano $CONF   then   sudo systemctl restart wicked
  Updates:          automatic. Every push to "$BRANCH" is tested, built and deployed within about a minute.
                    Force one now with: sudo $APP_DIR/LINUXSERV/update.sh --force

Still needed from a human (setup cannot do these for you):
  1. The DNS name $DOMAIN must point at this network's public IP.
  2. The router must forward ports 80 and 443 to this machine (not needed with a tunnel).
  3. Test from a phone on mobile data, not Wi-Fi: open https://$DOMAIN
DONE
if [ -n "$DUCK" ]; then
  cat <<DUCKDONE

DuckDNS: if $CONF still says DUCKDNS_TOKEN=your-duckdns-token-here,
  open it (sudo nano $CONF), paste the token from duckdns.org in its place, save, then
  sudo systemctl start wicked-duckdns.service && sudo journalctl -u wicked-duckdns -n 3
  It should say "$DOMAIN is up to date". After that it keeps itself updated every 5 minutes.
DUCKDONE
fi
