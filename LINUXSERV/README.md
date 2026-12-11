# Running a shard on a spare Linux box

This is the "no cloud account" way to host multiplayer: one always-on Linux
machine with a static IP runs the shard; players open its web address; every
push to git is picked up, tested, built and deployed by the box itself.

```
 phone / browser ──https──▶  Caddy (443)  ──▶  game server (127.0.0.1:8080)  ──▶  saves
                              │                     ▲
                              └ free HTTPS cert     └ restarted by wicked-update.timer
                                                      when the git branch moves
```

Everything the box needs is in this folder (`LINUXSERV/`). The Windows equivalent is in `WINDOWSSERV/`. There is nothing to `npm install`.

## The people and what each does

| Who | What |
|---|---|
| **Game owner (you)** | Decide the domain and branch, merge this PR, hand the buddy the package below, push updates afterwards. |
| **Box owner (your buddy)** | Own the machine and the router: DNS record, port forward, run one script. |
| **An AI helper (optional)** | Walks the buddy through it using `LINUXSERV/helper/`. Not needed once it is running. |

### 1. You do these first

1. **Pick the address players will type.** A domain costs about $10-15 a year at
   any registrar, and a free DuckDNS name (`yourgame.duckdns.org`) works too: see
   [docs/HOSTING-DUCKDNS.md](../docs/HOSTING-DUCKDNS.md), which also keeps the name
   updated by itself. Example: `play.yourdomain.com`.
2. **Decide which branch the box follows.** `main` means every push to main goes
   live within about a minute (if it passes the tests). If you would rather choose
   the moment, make a branch called `live` and merge into it when you want to ship.
3. Decide `MAX_PLAYERS` and `BOTS` (defaults: 50 and 20). They are in
   `/etc/somethingwicked/wicked.env` on the box and can be changed any time.

### 2. Give your buddy this package

- [ ] The repo address: `https://github.com/HuckleberryHamilton/SomethingWicked` (public, so no keys or logins are needed).
- [ ] The domain name from step 1, and a way to add its DNS record (or you add it yourself once he gives you the box's public IP).
- [ ] The branch name (`main` or `live`).
- [ ] Either `LINUXSERV/helper/index.html` (open it in a browser: it builds the AI prompt and has the checklist), or just this file.
- [ ] Confirmation that the box is **Debian or Ubuntu**, has about **1 GB RAM free**, and sits behind the static IP.
- [ ] An agreement about what the box is for: it will run a public web service, so it should not also hold anything private.

### 3. The walk-through (you, him, and optionally his AI)

Do these in order. Each has a check, so nobody has to guess.

1. **Look around** on the box. `cat /etc/os-release`, `df -h /`, `free -h`, and
   `sudo ss -ltnp | grep -E ':(80|443|8080)\b'` (nothing else should be using 80/443).
2. **Get the code.** `git clone https://github.com/HuckleberryHamilton/SomethingWicked ~/SomethingWicked`
3. **DNS (human step).** Add an `A` record: `play.yourdomain.com → <the static IP>`.
   Check: `getent hosts play.yourdomain.com` prints that IP. (DNS can take a few minutes.)
4. **Router (human step).** Forward TCP **80** and **443** to the box's LAN address
   (`hostname -I`). Also make that LAN address fixed ("DHCP reservation") so it never changes.
5. **Run the installer.**
   `cd ~/SomethingWicked && sudo bash LINUXSERV/setup.sh --domain play.yourdomain.com`
   Add `--branch live` if needed. It installs Node, a service
   user, the game, the services, and Caddy, then checks the game answers.
6. **Check it locally.** `curl -s http://127.0.0.1:8080/healthz` prints JSON with `"ok":true`.
7. **Check it from outside.** On a phone **using mobile data (Wi-Fi off)** open
   `https://play.yourdomain.com`. You should see the game boot and be offered to found a House.
   (Testing from the box itself or from home Wi-Fi can fail even when everything is fine,
   because many routers cannot loop traffic back to themselves.)
8. **Check the updater.** `sudo systemctl list-timers wicked-update.timer`, then
   `sudo bash /opt/somethingwicked/LINUXSERV/update.sh --force` ends with an `OK` line.
9. **Check the backup.** `sudo systemctl start wicked-backup.service && ls /var/lib/somethingwicked/backups`
10. **Reboot test.** `sudo reboot`, wait two minutes, run `sudo bash /opt/somethingwicked/LINUXSERV/status.sh`.
    Everything should be back without anyone touching it.
11. **Security sweep.** `sudo ss -ltnp`: the game must show `127.0.0.1:8080`, not `0.0.0.0:8080`.
    Only 80 and 443 should be forwarded on the router. Do not forward 22 (SSH).

When all eleven pass, the box is done. Ask him to paste you the output of
`status.sh` so you both have a "known good" snapshot.

## Day to day

**Shipping an update:** push to the branch. Within about a minute the box fetches it,
builds and tests it in a separate copy while the game keeps running, checks it can read
the saves, and puts it live:

- a change only to what the browser loads (`client/`, `web/`) goes live **without a
  restart**; open pages show **"A new version of the game is ready. Reload"**;
- a change to `server/` or `shared/` **restarts the game for a second or two**: players
  get a "valley is restarting" notice and reconnect by themselves. Houses, heirs, the
  season, shrine owners, bastion damage and a Raid Night in progress all carry over.

If the build or tests fail, the live game is never touched; if the new server will not
start, the box puts the last good version back. Either way `status.sh` says ATTENTION.
It will not retry the same broken commit; push a fix and it deploys. What survives and
what needs a full reset is spelled out in [docs/HOSTING-DUCKDNS.md](../docs/HOSTING-DUCKDNS.md#how-updates-go-live).

**Full reset (new valley):** only when a push bumps `SAVE_FORMAT`. The box holds that
update back and keeps the old version running until you run
`sudo bash /opt/somethingwicked/LINUXSERV/reset-valley.sh --yes`, which moves the old saves
aside (nothing is deleted) and starts the new version on empty saves.

**Is it healthy?** `sudo bash /opt/somethingwicked/LINUXSERV/status.sh`

**Logs:** `sudo journalctl -u wicked -f` (game), `sudo cat /var/lib/somethingwicked/state/update.log` (deploys).

**Change settings:** `sudo nano /etc/somethingwicked/wicked.env`, then `sudo systemctl restart wicked`.

**Installed before TRUST_PROXY was in the example?** Running setup again leaves an existing
`wicked.env` alone, so add the line `TRUST_PROXY=1` to it yourself and restart. Without it, every
player looks like 127.0.0.1 and the server-wide limit of 4 new Houses every 15 minutes is shared by everyone.

**Saves and backups:** saves are in `/var/lib/somethingwicked/data`; a compressed copy is
taken daily at about 04:15 into `/var/lib/somethingwicked/backups` (14 kept). To restore:
stop the game, gunzip a backup over `data/valley.db`, delete `valley.db-wal` and `valley.db-shm`, start the game.

**Roll back by hand:** `cd /opt/somethingwicked && sudo -u wicked git reset --hard <commit> && sudo bash LINUXSERV/update.sh --force`
only works if the branch also moves back, because the timer follows the branch. To pause
auto-deploys: `sudo systemctl stop wicked-update.timer`.

## If your buddy would rather not open router ports

Use a **Cloudflare Tunnel** instead of Caddy. It needs the domain to be on Cloudflare's
free DNS. In the Cloudflare dashboard (Zero Trust → Networks → Tunnels) create a tunnel,
copy the install command it shows for Debian/Ubuntu and run it on the box, and add a public
hostname `play.yourdomain.com` → `http://localhost:8080`. Then run the installer with
`--no-caddy`. No router changes, and the home IP stays hidden.

## What can go wrong

| Symptom | Likely cause | Fix |
|---|---|---|
| Caddy cannot get a certificate (`journalctl -u caddy`) | DNS not pointing at the box yet, or ports 80/443 not reaching it | Recheck steps 3 and 4. Some home ISPs block 80/443: use the tunnel. |
| Page loads but never connects ("Connecting to the shard…") | `ALLOWED_ORIGINS` does not match the address typed | The address in `wicked.env` must be exactly `https://play.yourdomain.com`. Restart after editing. |
| Works on mobile data, not at home | Router has no NAT loopback | Normal. Test from outside. |
| `status.sh` says ATTENTION | A pushed commit failed its tests or would not start | Read `/var/lib/somethingwicked/state/test.log` or `build.log`, push a fix. The old version keeps running. |
| Game answers nothing | The service crashed | `sudo journalctl -u wicked -n 50`; `sudo systemctl restart wicked` |
| Installer stops at "Node is still older…" | An older Node (nvm, an old package) is shadowing the new one | Remove it, run the installer again. It is safe to repeat. |

## Honest limits

- The installer, updater, backup and rollback logic were run end to end in a test
  sandbox against a local git repo (good update, failing tests, a server that will not
  start, recovery). The pieces that touch the outside world (apt, the NodeSource and
  Caddy package repos, the Cloudflare option, DNS, the router) could not be exercised
  there, so expect the first real run to need one fix-up round. The installer is safe to run again.
- Anyone who can push to the followed branch can run code on the box (as the unprivileged
  `wicked` user). Keep the repo's write access small, and consider a `live` branch.
- One box is one shard; a power cut or ISP outage is downtime.
- Sign-in is still the House token kept in the browser (see ROADMAP). Fine for friends, not for strangers.
- Roughly 50 simultaneous players is about 600 KB/s of upload at peak. Check the home connection's upload speed.
