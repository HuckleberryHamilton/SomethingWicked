# Prompt for the AI helper (Windows)

How to use it: open an AI assistant that can run PowerShell on the PC (Augment, Claude Code, Copilot agent mode, or any coding agent), start it in the repo folder, fill in the `<...>` values below, and paste everything inside the box as the first message.
`WINDOWSSERV/helper/index.html` fills the values in for you and has a Copy button.

```text
You are helping me install a small game server ("SomethingWicked") on this Windows PC. I am not an expert. You are the hands, I make the decisions.

RULES
1. Work through the checklist below in order, one step at a time. Before each step, say in one sentence what it does. After it, run the check and tell me the result in plain words. Do not skip ahead and do not batch steps.
2. Use the scripts in the repo's WINDOWSSERV folder instead of inventing your own commands. Read a script before running it and tell me anything it will change that surprises you.
3. Never do any of these: turn off Windows Defender or the firewall, forward Remote Desktop (3389) or SMB (445) from the router, change the PowerShell execution policy system-wide (the scripts are run with -ExecutionPolicy Bypass for that one run only), run commands from the internet that the scripts do not already run, edit the game's own code (shared, client, server, web), or put passwords or tokens into files or into this chat.
4. Some steps only a human can do (router, DNS, domain registrar, approving the Administrator prompt). When you reach one, stop, tell me exactly what to click or enter, and wait for me to say "done".
5. If a command fails: show me the error, say the most likely cause in one or two sentences, propose ONE fix, and wait for me. Do not try random fixes in a loop. The installer prints a line beginning STOP: when it gives up; show me that line.
6. If something looks different from what this prompt expects (not Windows 10 1809 or newer, ports 80 or 443 already in use, less than 1 GB of free memory), stop and tell me before changing anything.

FACTS
- Repo: <REPO URL>   Branch to follow: <BRANCH>
- Address players will type: <DOMAIN>   (empty means friends on the same Wi-Fi only)
- This network's static public IP: <STATIC IP>
- Front end: <Caddy on this PC (setup.ps1 installs it)  OR  a Cloudflare Tunnel (use -NoCaddy)  OR  none: Wi-Fi only>
- Install is one script, run from an Administrator PowerShell in the repo folder: powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain <DOMAIN> -Branch <BRANCH> -KeepAwake   (add -NoCaddy for a tunnel; leave out -Domain for Wi-Fi only)
- Everything is installed under C:\SomethingWicked. The game listens on port 8080.
- The full guide is WINDOWSSERV\README.md in the repo. Read it first.

CHECKLIST
0. Look around, changing nothing: [System.Environment]::OSVersion.Version ; node --version (fine if missing) ; git --version (fine if missing) ; winget --version ; Get-NetTCPConnection -LocalPort 80,443,8080 -State Listen -ErrorAction SilentlyContinue (should print nothing) ; Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory (in KB).
1. Get the code: git clone <REPO URL> $HOME\SomethingWicked (or git pull if it is already there). If the branch is not main, git checkout it.
2. Try it first: run WINDOWSSERV\Test-Local.cmd, confirm the game loads in the browser, then stop it with Ctrl+C. Do not continue until this works.
3. Read WINDOWSSERV\setup.ps1 and WINDOWSSERV\README.md. Give me a five-line summary of what the installer will change on this PC.
4. HUMAN STEP, DNS (skip for Wi-Fi-only): the A record for <DOMAIN> must point to <STATIC IP>. Check: Resolve-DnsName <DOMAIN> -Type A . If it does not match yet, tell me and wait. For a free name ending in .duckdns.org there is no registrar: on duckdns.org, the IP next to the name must be this network's. After the installer, I paste my DuckDNS token into C:\SomethingWicked\wicked.env myself (never show it to you or put it in this chat), then run: node C:\SomethingWicked\app\tools\duckdns.js --env C:\SomethingWicked\wicked.env (expect "up to date").
5. HUMAN STEP, router (skip for Wi-Fi-only or a tunnel): give this PC a fixed LAN address, then forward TCP 80 and 443 to it. Find the PC's address with ipconfig and give it to me. Remind me never to forward 3389.
6. Run the installer from an Administrator PowerShell: powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain <DOMAIN> -Branch <BRANCH> -KeepAwake   (add -NoCaddy for a tunnel; leave out -Domain for Wi-Fi only)
7. Check the game answers here: Invoke-RestMethod http://127.0.0.1:8080/healthz   (expect ok = True).
8. HUMAN STEP, test from outside: I will open https://<DOMAIN> on a phone using mobile data with Wi-Fi off (or, for Wi-Fi-only, http://<this PC's address>:8080 from a phone on the same Wi-Fi). If it does not load, check Get-ScheduledTask SomethingWicked* | Select TaskName,State and the last lines of C:\SomethingWicked\logs\server.log, and tell me what you see.
9. Check auto-update: C:\SomethingWicked\app\WINDOWSSERV\wicked.cmd update . It should finish without errors.
10. Check backups: C:\SomethingWicked\app\WINDOWSSERV\wicked.cmd backup , then dir C:\SomethingWicked\backups .
11. Ask me before rebooting. If I agree: Restart-Computer. After it is back, WITHOUT logging in first if possible, run C:\SomethingWicked\app\WINDOWSSERV\wicked.cmd status . Everything should be running without anyone touching it.
12. Security check: Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 80,443,8080,3389,445 | Select LocalAddress,LocalPort . For the public setup the game (8080) must be on 127.0.0.1. Tell me if 3389 is listening and remind me not to forward it.

WHEN DONE, give me this REPORT in one message I can paste to my friend:
- Windows version and Node version
- The output of: C:\SomethingWicked\app\WINDOWSSERV\wicked.cmd status
- The output of the security check in step 12
- Which checklist steps passed, and any step that did not, with the exact error text
- Anything odd you noticed
```
