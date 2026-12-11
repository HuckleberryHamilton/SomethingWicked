# SomethingWicked on Windows

Two things in this folder:

1. **Try it on your own PC in two minutes** (`Test-Local.cmd`). Nothing is installed, nothing runs in the background.
2. **Make a Windows PC an always-on server** (`setup.ps1`), for friends to play on. It restarts itself after power cuts, updates itself when you push to git, and backs up the saves every night.

The Linux version of the same thing is in `../LINUXSERV/`. Players cannot tell which one they are on.

---

## 1. Try it on your PC

You need **Node.js 22.13 or newer**. If you do not have it, open PowerShell and run `winget install OpenJS.NodeJS.LTS`, then close that window.

1. Unzip the whole `SomethingWicked` folder somewhere ordinary (Desktop or Documents is fine).
2. Double-click **`WINDOWSSERV\Test-Local.cmd`**.
3. A black window builds the game, starts a server, and opens your browser. It also prints a second address for phones.
4. **If Windows asks about the firewall, tick "Private networks" and click Allow.** Without that, phones cannot connect (your own browser still can).
5. Stop it with **Ctrl+C** in the window. It saves first. (Windows may ask "Terminate batch job (Y/N)?" Press Y.)

Options (add them after the name in a Command Prompt, or make a shortcut): `--fresh` starts with empty saves, `--port 9000` uses another port, `--bots 40` changes how many bots fill the valley, `--no-open` does not open the browser. Test saves live in `data-test\` and never touch anything else.

### What to check before you ship anything

Tick these off. Each one proves a piece of what the real server does.

- [ ] **It runs.** Browser shows the boot screen, then lets you found a House and walk around. Bots are in the valley.
- [ ] **Phone works.** On a phone on the same Wi-Fi, open the second address. Found a different House. You can see each other.
- [ ] **Saves survive a restart.** Play a minute, press Ctrl+C, run `Test-Local.cmd` again (without `--fresh`). Your House is still there. (It uses the saved token in the browser, so use the same browser.)
- [ ] **Players are warned.** With the game open, press Ctrl+C in the window: the game shows "The valley is restarting for an update" before it reconnects (it will keep trying while the server is down, then you start it again and it comes back).
- [ ] **The "new version" banner works.** With the game open, open `dist\build.json` in Notepad, change one letter in the long build value, and save. Within about 30 seconds (or as soon as you switch back to the tab) the game shows "A new version of the game is ready. Reload / Later". Reload brings you back in.
- [ ] **Offline mode still works.** Open `http://localhost:8080/?offline` (use your port). The game runs entirely in the page with bot Houses and saves to the browser, as before.

If anything fails, copy the text in the black window and send it over.

---

## 2. Make a PC the always-on server

Use this on the PC that will stay on (a mini PC works well). Requirements: Windows 10 (1809 or newer) or Windows 11, the internet, and an Administrator account. About 1 GB of free memory. A wired connection is nicer than Wi-Fi.

### Two flavours

| You want | Command (in an **Administrator** PowerShell, from the SomethingWicked folder) |
|---|---|
| **Friends on the same Wi-Fi** (no domain, no router changes) | `powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1` |
| **Anyone on the internet** with a domain and a static IP | `powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain play.example.com` |
| Internet, but **no router changes** (Cloudflare Tunnel) | add `-NoCaddy` to the line above, then do the tunnel steps below |

Useful extras: `-Branch live` (follow a different branch), `-KeepAwake` (never sleep while plugged in), `-Repo URL`.

### What the installer does

- Installs **Git** and **Node.js** with winget if they are missing.
- Puts everything under `C:\SomethingWicked`: `app\` (the game), `data\` (saves), `backups\`, `logs\`, `state\`, and `wicked.env` (settings).
- Creates background tasks in Task Scheduler that run as **you**, with no window and without needing you to be logged in:
  - `SomethingWicked` starts at boot and restarts the game if it ever stops.
  - `SomethingWicked-Update` checks git every minute.
  - `SomethingWicked-Backup` copies the saves at about 4:15 each morning (14 kept).
  - `SomethingWicked-Caddy` (public flavour only) gives you HTTPS.
- Opens only the ports it needs in Windows Firewall (80 and 443 for the public flavour; the game port for private networks only for the Wi-Fi flavour).
- Checks the game answers before it says it is done. Safe to run again.

### Public flavour: the two things only a human can do

1. **DNS:** an `A` record, `play.example.com` pointing at the static IP.
2. **Router:** forward TCP **80** and **443** to this PC. First give the PC a fixed LAN address ("DHCP reservation") so it never changes. Do not forward 3389 (Remote Desktop) or anything else.

Then test from a phone on **mobile data** (not Wi-Fi): `https://play.example.com`. Many routers cannot loop traffic back to themselves, so testing from the same network can fail even when it is fine.

### Cloudflare Tunnel (no router changes)

The domain must use Cloudflare's free DNS. Run the installer with `-NoCaddy`. Then in the Cloudflare dashboard (Zero Trust, Networks, Tunnels) create a tunnel, choose Windows, and run the install command it shows in an Administrator PowerShell (it installs a Windows service). Add a public hostname `play.example.com` pointing at `http://localhost:8080`.

### Day to day: the `wicked` command

From the app folder, `C:\SomethingWicked\app\WINDOWSSERV\wicked.cmd <word>` (add that folder to your PATH if you like):

| Word | Does |
|---|---|
| `status` | One screen: is it running, who is on, last update, backups. |
| `update` | Check git right now. |
| `backup` | Make a backup right now. |
| `restart` | Save and restart the game (takes a few seconds). |
| `pause` / `resume` | Stop the game and turn auto-update off (and back on). |
| `reset` | Start a brand-new valley (asks you to type RESET). The old saves are moved aside, not deleted. Only needed for an update that changes the save format. |
| `logs` | Watch the game log live. |
| `uninstall` | Remove the tasks and firewall rules. Saves are left alone. |

**Shipping an update:** push to the branch. Within about a minute the PC fetches it, builds and tests it in a separate copy while the game keeps running, and puts it live. A change only to what the browser loads (`client`, `web`) goes live without a restart; a change to `server` or `shared` restarts the game for a second or two (players are told, reconnect by themselves, and keep their Houses, heirs, the season, shrines and a Raid Night in progress). Open pages then show a "new version ready, Reload" banner. If the tests fail the live game is never touched; if the new version will not start, it puts the last good version back. `wicked status` says ATTENTION either way. It will not retry the same broken commit; push a fix. An update that bumps `SAVE_FORMAT` is held back until you run `wicked reset`. Details, and the free DuckDNS address option: [docs/HOSTING-DUCKDNS.md](../docs/HOSTING-DUCKDNS.md).

**Change settings:** `notepad C:\SomethingWicked\wicked.env`, then `wicked restart`.

**Installed before TRUST_PROXY was in the example?** Running setup again leaves an existing `wicked.env` alone. For a public setup (Caddy or a tunnel), add the line `TRUST_PROXY=1` yourself and run `wicked restart`. Without it, every player looks like 127.0.0.1 and the limit of 4 new Houses every 15 minutes is shared by everyone. Leave it out on a Wi-Fi only setup.

**Restore a backup:** run `wicked pause`. Each backup is a `.gz` copy of `valley.db`: extract it with 7-Zip over `C:\SomethingWicked\data\valley.db`, delete `valley.db-wal` and `valley.db-shm` if they exist next to it, then run `wicked resume`.

### Windows things to know

- **Sleep and Windows Update.** Use `-KeepAwake` for a dedicated PC, and set "Active hours" (Settings, Windows Update) to cover play time so it does not reboot mid-raid. After a reboot the game comes back by itself, and the tasks run even before anyone logs in.
- **Password changes.** The tasks run as the account that ran setup. If you rename that account or delete it, run `setup.ps1` again.
- **Antivirus** sometimes dislikes Node listening on a port. Allow `node.exe` if it asks.
- Anyone who can push to the followed branch can run code on this PC as your account. Keep the repo's write access small, or use a `live` branch you merge into on purpose.
- Sign-in is still the House token kept in the browser (see ROADMAP). Fine for friends.

### Honest limits

The update, rollback, backup, status and supervisor logic is plain Node and was tested end to end in a sandbox (good update, failing tests, a server that will not start, recovery). `Test-Local` was run there too. **`setup.ps1` and `wicked.ps1` could not be run in that sandbox** because it has no Windows or PowerShell: they are written for Windows PowerShell 5.1 (built into Windows 10 and 11) and checked by reading, but expect that the first real run may need a fix. If it stops, it prints a line starting `STOP:`; send that line over. It is safe to run again.
