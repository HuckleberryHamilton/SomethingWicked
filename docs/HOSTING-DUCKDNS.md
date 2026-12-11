# Hosting at a friend's place with a free DuckDNS name

This is the setup for running the game on an always-on machine at someone
else's house (the "box"), under a fixed, free address like
`yourgame.duckdns.org`. Players type that address; it never changes when the
game restarts. Pushes to the branch the box follows go live by themselves.

```
 phone ──https──▶ yourgame.duckdns.org ──▶ friend's router (80, 443) ──▶ Caddy on the box ──▶ game (127.0.0.1:8080)
                      ▲
                      └ the box tells DuckDNS its address every 5 minutes
```

The install itself is the normal self-host kit: [LINUXSERV](../LINUXSERV/README.md)
for Debian or Ubuntu, [WINDOWSSERV](../WINDOWSSERV/README.md) for Windows. This page
is only what is different with DuckDNS, plus how updates behave.

## Know the trade-off first

With ports 80 and 443 forwarded, **the friend's home IP address is public**:
anyone can look up `yourgame.duckdns.org` and see it, and anything aimed at the
game (floods, scans) lands on their home connection. That is fine for a group of
friends; for strangers, a Cloudflare Tunnel with your own domain hides the IP
and needs no open ports. Keep the box for the game only, never forward SSH (22)
or Remote Desktop (3389), and agree with the friend about it.

## 1. You (the game owner): the DuckDNS name

1. Sign in at duckdns.org (it uses an existing Google, GitHub or other account;
   that sign-in is yours to do).
2. Add a subdomain, for example `yourgame`. Put the friend's **public** IP in
   the box next to it (they can see it at any "what is my IP" page from home)
   and press update ip.
3. Copy the **token** shown at the top of the page. It is a password for your
   DuckDNS names: send it to the friend privately (not in a group chat, not in
   git), or type it into the box yourself.

## 2. The friend (box owner): router

1. Give the box a fixed LAN address in the router ("DHCP reservation").
2. Forward TCP **80** and **443** to that address. Nothing else.

Port 80 must reach the box too: Caddy uses it to prove to Let's Encrypt that it
owns the name before it gets the HTTPS certificate. Some home internet
providers block 80 or 443; if the certificate never arrives, that is the usual
reason (use a tunnel then).

## 3. Install on the box

Linux (Debian/Ubuntu):

    git clone https://github.com/HuckleberryHamilton/SomethingWicked ~/SomethingWicked
    cd ~/SomethingWicked && sudo bash LINUXSERV/setup.sh --domain yourgame.duckdns.org --branch main

Windows (Administrator PowerShell, in the cloned folder):

    powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain yourgame.duckdns.org

A name ending in `.duckdns.org` makes the installer also:

- fill `DUCKDNS_DOMAIN=yourgame` into the settings file, with a placeholder token;
- turn on the DuckDNS updater (`wicked-duckdns.timer` on Linux, the
  `SomethingWicked-DuckDNS` task on Windows), every 5 minutes.

The rest is as usual: Caddy for HTTPS on the DuckDNS name, the game on
127.0.0.1 only, `ALLOWED_ORIGINS=https://yourgame.duckdns.org`, and
`TRUST_PROXY=1` so each player's real address comes through Caddy (without it
everyone looks like 127.0.0.1 and shares one limit of 4 new Houses per 15 minutes).

## 4. Put the token in (by hand, on the box)

Open the settings file and replace `your-duckdns-token-here` with the token:

- Linux: `sudo nano /etc/somethingwicked/wicked.env` (readable only by root and the game's service user)
- Windows: `notepad C:\SomethingWicked\wicked.env`

Check it:

- Linux: `sudo systemctl start wicked-duckdns.service && sudo journalctl -u wicked-duckdns -n 3`
- Windows: `node C:\SomethingWicked\app\tools\duckdns.js --env C:\SomethingWicked\wicked.env`

It should say `yourgame.duckdns.org is up to date`. The token is only ever sent
to duckdns.org, never printed, and the game process itself does not get it.
With a static IP the updater rarely changes anything; it is there so the name
follows if the provider ever changes the address.

## 5. Check from outside

On a phone **on mobile data (Wi-Fi off)** open `https://yourgame.duckdns.org`.
Then run `status.sh` (Linux) or `wicked status` (Windows): everything should
say active, and the public URL line should show 200.

## How updates go live

Push to the branch the box follows. Within about a minute the box:

1. builds and tests the new version **in a separate copy**, while the game keeps
   running untouched;
2. checks the new version can read the existing saves;
3. puts it live, in one of two ways:

| What the push changed | What players see |
|---|---|
| Only what the browser loads: `client/`, `web/` (and docs, tests, tools) | **Nothing is interrupted.** The server starts serving the new pages at once; open games show "A new version of the game is ready. Reload". |
| The server or the simulation: `server/`, `shared/`, `package.json`, the service that runs the game | **A restart of a second or two.** Players get "The valley is restarting for an update", their game reconnects by itself, and they get the Reload banner. If the message format changed (`PROTOCOL`), the page reloads itself. |

Across that restart nothing a player owns is lost: every House (home, stash,
perks, heirloom, grudge), each heir where they stood (level, gear, bag, quests;
an heir in a delve wakes at its mouth), the season, its score and clock, who
holds each shrine, bastion damage, a Raid Night in progress with its time left,
and the memorial. What does start fresh: monsters and lairs, open delves,
parties, and the bot Houses that fill the valley.

If the build or the tests fail, nothing changes on the live game and status
says ATTENTION; push a fix. If the new version will not start, the box puts
the last good version back.

## When a full reset is still needed

Only when you change the **foundation of the saves**: rename or restructure
what a House or heir saves in a way the loading code (`addHouse`,
`restoreHeirState`) cannot read from older saves. Then:

1. Bump `SAVE_FORMAT` in `shared/constants.js` in that same push.
2. The box sees the saves are an older format and **holds the update back**:
   the old version keeps running, and status says ATTENTION ... changes the save format.
3. When you are ready for a new valley, run the reset on the box:
   `sudo bash /opt/somethingwicked/LINUXSERV/reset-valley.sh --yes` (Linux) or
   `wicked reset` (Windows). It stops the game, **moves** the old saves aside
   (nothing is deleted), deploys the newest version on empty saves and starts it.

These do **not** need a reset:

- new items, monsters, abilities, balance, UI, new save fields with a default
  (`addHouse` fills missing fields in);
- a new valley layout: bump `WORLD_GEN`, and saved heirs simply wake at their hearth;
- a protocol change: bump `PROTOCOL`, and open pages reload themselves.

Changing `SEED` in the settings file is a different valley: shrines and raids
start fresh, Houses and heirs carry over.

## Day to day

- Is it healthy? `sudo bash /opt/somethingwicked/LINUXSERV/status.sh` or `wicked status`.
- What did the last update do? The `last update` line in status, or `/var/lib/somethingwicked/state/update.log`.
- Pause automatic updates: `sudo systemctl stop wicked-update.timer` or `wicked pause`.
- If you want to choose the moment updates ship, have the box follow a `live`
  branch and merge into it when you are ready.
