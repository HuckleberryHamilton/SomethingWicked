#!/usr/bin/env bash
# Full reset: start a brand-new valley. Only needed when an update changes the
# save format (status.sh then says ATTENTION ... changes the save format), or
# when you simply want a fresh start. Normal updates never need this.
#
#   sudo bash /opt/somethingwicked/LINUXSERV/reset-valley.sh          # says what it would do
#   sudo bash /opt/somethingwicked/LINUXSERV/reset-valley.sh --yes    # does it
#
# Nothing is deleted: the old saves are moved aside to
# /var/lib/somethingwicked/data.before-reset-<date>, and the script prints
# how to put them back.
set -euo pipefail

conf="${WICKED_CONF:-/etc/somethingwicked/wicked.env}"
# shellcheck disable=SC1090
[ -r "$conf" ] && { set -a; . "$conf"; set +a; }
base="${STATE_DIR:-/var/lib/somethingwicked}"
data="${DATA_DIR:-$base/data}"
app="${APP_DIR:-/opt/somethingwicked}"
aside="$data.before-reset-$(date +%Y%m%d-%H%M%S)"

if [ "${1:-}" != "--yes" ]; then
  cat <<INFO
This starts a brand-new valley. Every House, heir, season score and the memorial start over.
It will:
  1. pause automatic updates and stop the game (players are told and disconnected),
  2. move the saves from $data to $aside (nothing is deleted),
  3. deploy the newest version of the branch on empty saves and start the game,
  4. turn automatic updates back on.
To do it, run again with --yes
INFO
  exit 0
fi

[ "$(id -u)" = 0 ] || { echo "Run this with sudo." >&2; exit 1; }
echo "==> pausing updates and stopping the game"
systemctl stop wicked-update.timer
systemctl stop wicked
echo "==> moving the saves aside to $aside"
if [ -d "$data" ]; then mv "$data" "$aside"; fi
mkdir -p "$data"
chown wicked:wicked "$data"
rm -f "$base/state/held-commit" "$base/state/bad-commit"
echo "==> deploying the newest version on a fresh valley"
bash "$app/LINUXSERV/update.sh" --force || echo "update.sh reported a problem: run status.sh"
systemctl start wicked
systemctl start wicked-update.timer
cat <<DONE

Done: a new valley is running. The old saves are in $aside
To put them back later: sudo systemctl stop wicked-update.timer wicked
  then: sudo mv $data $data.unused && sudo mv $aside $data
  then: sudo systemctl start wicked wicked-update.timer
  (that only works with a version of the game that can read them)
DONE
