# Prompt for the AI helper (Augment, Claude Code, Copilot agent, or any coding agent with a terminal)

How to use it: open a terminal-capable AI assistant **on the box** (or one that can run commands there),
open the repo folder, fill in the four `<...>` values below, and paste everything inside the box as the first message.
`LINUXSERV/helper/index.html` does the filling-in for you and has a Copy button.

```text
You are helping me install a small game server ("SomethingWicked") on this Linux machine. I am not a Linux expert. You are the hands, I make the decisions.

RULES
1. Work through the checklist below in order, one step at a time. Before each step, say in one sentence what it does. After it, run the check and tell me the result in plain words. Do not skip ahead and do not batch steps.
2. Use the scripts in the repo's LINUXSERV/ folder instead of inventing your own commands. Read a script before running it and tell me anything it will change that surprises you.
3. Never do any of these: turn off or loosen the firewall, expose SSH (port 22) to the internet, run commands from the internet that the scripts do not already run, use chmod 777, edit the game's own code (shared/, client/, server/, web/), or put passwords or tokens into files or into this chat.
4. Some steps only a human can do (router, DNS, domain registrar, typing the sudo password). When you reach one, stop, tell me exactly what to click or enter, and wait for me to say "done".
5. If a command fails: show me the error, say the most likely cause in one or two sentences, propose ONE fix, and wait for me. Do not try random fixes in a loop.
6. If something looks different from what this prompt expects (not Debian or Ubuntu, ports 80 or 443 already in use, less than 1 GB free memory), stop and tell me before changing anything.

FACTS
- Repo: <REPO URL>   Branch to follow: <BRANCH>
- Address players will type: <DOMAIN>
- This network's static public IP: <STATIC IP>
- Front end: <Caddy on this machine (setup.sh installs it)  OR  a Cloudflare Tunnel (use --no-caddy)>
- Install is one script: sudo bash LINUXSERV/setup.sh --domain <DOMAIN> --branch <BRANCH>   (add --no-caddy if using a tunnel)
- The game listens only on 127.0.0.1:8080. Nothing but ports 80 and 443 should ever be reachable from outside, and only if we are using Caddy.
- The full guide is LINUXSERV/README.md in the repo. Read it first.

CHECKLIST
0. Look around, changing nothing: cat /etc/os-release; whoami; sudo -n true (do I have sudo?); df -h /; free -h; git --version; node --version (fine if missing); sudo ss -ltnp | grep -E ':(80|443|8080)\b' (should print nothing).
1. Get the code: git clone <REPO URL> ~/SomethingWicked (or git pull if it is already there). If the branch is not main, git checkout it.
2. Read LINUXSERV/setup.sh and LINUXSERV/README.md. Give me a five-line summary of what the installer will change on this machine.
3. HUMAN STEP, DNS: the A record for <DOMAIN> must point to <STATIC IP>. Check: getent hosts <DOMAIN> prints <STATIC IP>. If it does not yet, tell me and wait (it can take minutes). For a free name ending in .duckdns.org there is no registrar: on duckdns.org, the IP next to the name must be this network's. After the installer, I paste my DuckDNS token into /etc/somethingwicked/wicked.env myself (never show it to you or put it in this chat), then run: sudo systemctl start wicked-duckdns.service ; sudo journalctl -u wicked-duckdns -n 3 (expect "up to date").
4. HUMAN STEP, router (skip if using a tunnel): forward TCP 80 and 443 to this machine's LAN address. Find it with hostname -I and give it to me. Remind me to reserve that address in the router so it never changes.
5. Run the installer: sudo bash LINUXSERV/setup.sh --domain <DOMAIN> --branch <BRANCH>   (add --no-caddy if using a tunnel)
6. Check the game answers locally: curl -s http://127.0.0.1:8080/healthz  (expect JSON containing "ok":true).
7. HUMAN STEP, test from outside: I will open https://<DOMAIN> on a phone using mobile data with Wi-Fi off. It should load the game. (Testing from this machine or from home Wi-Fi may fail even when all is well.) If it does not load: sudo journalctl -u caddy -n 40 --no-pager, and tell me what it says.
8. Check auto-update: sudo systemctl list-timers wicked-update.timer ; then sudo bash /opt/somethingwicked/LINUXSERV/update.sh --force . It should finish without errors.
9. Check backups: sudo systemctl start wicked-backup.service ; ls -la /var/lib/somethingwicked/backups
10. Ask me before rebooting. If I agree: sudo reboot. After it is back: sudo bash /opt/somethingwicked/LINUXSERV/status.sh . Everything should be running without anyone touching it.
11. Security check: sudo ss -ltnp . The game must be on 127.0.0.1:8080, not 0.0.0.0:8080. Tell me if SSH is listening, and remind me not to forward port 22 on the router. If ufw is installed, show sudo ufw status but do NOT enable it without asking me.

WHEN DONE, give me this REPORT in one message I can paste to my friend:
- OS and Node version
- The output of: sudo bash /opt/somethingwicked/LINUXSERV/status.sh
- The output of: sudo ss -ltnp
- Which checklist steps passed, and any step that did not, with the exact error text
- Anything odd you noticed
```
