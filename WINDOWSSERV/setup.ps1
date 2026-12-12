<#
 .SYNOPSIS
  Install SomethingWicked as an always-on server on Windows 10 or 11.
  Safe to run again: it only fills in what is missing.

 .EXAMPLE
  # LAN only (phones on the same Wi-Fi, no domain):
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1

 .EXAMPLE
  # Public, with a domain (Caddy gets the HTTPS certificate):
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain play.example.com

 .EXAMPLE
  # Public, with a free DuckDNS name (also keeps the name pointing at this network):
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain yourgame.duckdns.org

 .EXAMPLE
  # Public with no domain: a free Cloudflare quick tunnel whose address changes
  # each time it starts, published to the landing page's Play button. Wakes the
  # PC at 7 AM and keeps it up for 14 hours:
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -QuickTunnel -WakeAt 7:00AM

 .EXAMPLE
  # Public behind a Cloudflare Tunnel (no router changes):
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain play.example.com -NoCaddy

 .NOTES
  Run it from an Administrator PowerShell. Options:
   -Domain NAME   the address players type (leave out for LAN only)
   -Repo URL      git address to deploy from (default: this checkout's origin)
   -Branch NAME   branch to follow (default main)
   -NoCaddy       do not install the web front (a tunnel does HTTPS)
   -QuickTunnel   no domain: run a Cloudflare quick tunnel and publish its
                  address for the landing page (needs a GitHub token, see README)
   -WakeAt TIME   wake this PC from sleep every day at TIME (like 7:00AM)
   -AwakeHours N  after that wake, keep it from sleeping on its own for N hours (default 14)
   -KeepAwake     stop this PC from sleeping while plugged in
   -Root PATH     where to install (default C:\SomethingWicked)
#>
param(
  [string]$Domain = '',
  [string]$Repo = '',
  [string]$Branch = 'main',
  [string]$Root = 'C:\SomethingWicked',
  [switch]$NoCaddy,
  [switch]$KeepAwake,
  [switch]$QuickTunnel,
  [string]$WakeAt = '',
  [double]$AwakeHours = 14
)
# Cmdlet failures stop the script; native programs (git, winget, node) are checked by hand.
$PSDefaultParameterValues['*:ErrorAction'] = 'Stop'
trap { Write-Host ''; Write-Host ('STOP: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }

function Step($m) { Write-Host ''; Write-Host "==> $m" -ForegroundColor Cyan }
function Die($m) { Write-Host ''; Write-Host "STOP: $m" -ForegroundColor Red; exit 1 }
function Have($n) { return [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function NodeOk {
  if (-not (Have 'node')) { return $false }
  $v = (& node -p 'process.versions.node').Trim().Split('.')
  return ([int]$v[0] -gt 22) -or (([int]$v[0] -eq 22) -and ([int]$v[1] -ge 13))
}
function Winget-Install($id) {
  if (-not (Have 'winget')) { Die "winget is not available on this PC. Install $id by hand (Node: https://nodejs.org  Git: https://git-scm.com), open a new window, and run this again." }
  & winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
  Refresh-Path
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Die 'Open PowerShell as Administrator (right-click, Run as administrator) and run this again.' }
if ($Domain -match '[/ :]') { Die '-Domain should be just the name, like play.example.com (no https://)' }
if ($QuickTunnel -and $Domain) { Die 'Use -QuickTunnel without -Domain (a quick tunnel makes its own address), or -Domain with -NoCaddy for a named tunnel.' }
$WakeTime = $null
if ($WakeAt) {
  try { $WakeTime = [datetime]::Parse($WakeAt) } catch { Die "-WakeAt should be a time like 7:00AM (got '$WakeAt')" }
  if ($AwakeHours -le 0 -or $AwakeHours -gt 23) { Die '-AwakeHours should be between 1 and 23' }
}

$HereRepo = Split-Path -Parent $PSScriptRoot
if (-not $Repo) {
  $Repo = (& git -c safe.directory=* -C $HereRepo remote get-url origin 2>&1 | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { $Repo = '' }
  if (-not $Repo) { Die 'Could not tell which repo to deploy. Add -Repo https://github.com/OWNER/SomethingWicked' }
}
$Repo = $Repo -replace '^git@github\.com:', 'https://github.com/'

$App = Join-Path $Root 'app'
$Conf = Join-Path $Root 'wicked.env'
$Public = [bool]$Domain
$UseCaddy = $Public -and (-not $NoCaddy)
# a free DuckDNS name: the PC keeps it pointing here (needs the token in wicked.env)
$Duck = ''
if ($Domain -match '^(?:.+\.)?([a-z0-9-]+)\.duckdns\.org$') { $Duck = $Matches[1] }

Step 'Tools (Git and Node.js 22.13 or newer)'
if (-not (Have 'git')) { Winget-Install 'Git.Git' }
if (-not (Have 'git')) { Die 'Git is still not found. Open a new PowerShell window and run this again.' }
if (-not (NodeOk)) { Winget-Install 'OpenJS.NodeJS.LTS' }
if (-not (NodeOk)) { Die 'Node.js 22.13 or newer is still not found. Open a new PowerShell window and run this again.' }
Write-Host ('node ' + (& node --version) + ', ' + (& git --version))
$Node = (Get-Command node).Source

Step "Folders under $Root"
foreach ($d in @('', 'data', 'backups', 'state', 'logs')) { New-Item -ItemType Directory -Force -Path (Join-Path $Root $d) | Out-Null }

Step "Game code from $Repo ($Branch)"
if (Test-Path (Join-Path $App '.git')) {
  & git -C $App fetch --quiet origin $Branch
  if ($LASTEXITCODE -ne 0) { Die 'git fetch failed. Check the internet connection.' }
  & git -C $App checkout --quiet -B $Branch FETCH_HEAD
} else {
  & git clone --quiet --branch $Branch $Repo $App
  if ($LASTEXITCODE -ne 0) { Die "git clone failed for $Repo (branch $Branch)." }
}

$env:WICKED_HOME = $Root
Step "Settings file $Conf"
if (Test-Path $Conf) {
  Write-Host 'already there: leaving it alone'
} else {
  $hostIp = if ($UseCaddy -or $NoCaddy -or $QuickTunnel) { '127.0.0.1' } else { '0.0.0.0' }
  $origins = if ($Public) { "https://$Domain" } else { '' }
  # behind Caddy or a tunnel, the proxy knows each player's real address
  $trustProxy = if ($UseCaddy -or $NoCaddy -or $QuickTunnel) { '1' } else { '0' }
  $t = Get-Content -Raw (Join-Path $App 'WINDOWSSERV\wicked.env.example')
  $t = $t.Replace('@DOMAIN@', $Domain).Replace('@REPO@', $Repo).Replace('@BRANCH@', $Branch).Replace('@HOST@', $hostIp).Replace('@ROOT@', $Root).Replace('@ORIGINS@', $origins).Replace('@TRUST_PROXY@', $trustProxy).Replace('@DUCKDNS_DOMAIN@', $Duck)
  [IO.File]::WriteAllText($Conf, $t, (New-Object Text.UTF8Encoding $false))
  Write-Host "written (edit it with Notepad, then run: wicked restart)"
}
if ($QuickTunnel) {
  # also fixes an older wicked.env: game on this PC only, TRUST_PROXY=1, any trycloudflare address, play-link lines
  & $Node (Join-Path $App 'WINDOWSSERV\ops\tunnel.mjs') --configure
  if ($LASTEXITCODE -ne 0) { Die "Could not update $Conf for the quick tunnel." }
}
# it holds passwords (DuckDNS, GitHub tokens): only this account, Administrators and Windows itself may read it
$meNow = [Security.Principal.WindowsIdentity]::GetCurrent().Name
& icacls $Conf /inheritance:r /grant:r "${meNow}:(F)" '*S-1-5-18:(F)' '*S-1-5-32-544:(F)' | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host "Note: could not limit who can read $Conf" -ForegroundColor Yellow }
$port = 8080
foreach ($line in Get-Content $Conf) { if ($line -match '^\s*PORT\s*=\s*(\d+)') { $port = [int]$Matches[1] } }

Step 'First build'
& $Node (Join-Path $App 'tools\build.js')
if ($LASTEXITCODE -ne 0) { Die 'The build failed.' }
(& git -C $App rev-parse HEAD) | Set-Content -Encoding ascii (Join-Path $Root 'state\last-good')

Step 'Background tasks (start at boot, run as you, no window)'
$me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType S4U -RunLevel Limited
function New-Wrapped($script, $extraEnv) {
  $cmd = "/c set `"WICKED_HOME=$Root`" && $extraEnv `"$Node`" `"$script`""
  return New-ScheduledTaskAction -Execute 'cmd.exe' -Argument $cmd -WorkingDirectory $App
}
$forever = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Seconds 0)
$short = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)

Register-ScheduledTask -TaskName 'SomethingWicked' -Principal $principal -Settings $forever `
  -Action (New-Wrapped (Join-Path $App 'WINDOWSSERV\ops\supervise.mjs') '') -Trigger (New-ScheduledTaskTrigger -AtStartup) -Force | Out-Null
Register-ScheduledTask -TaskName 'SomethingWicked-Update' -Principal $principal -Settings $short `
  -Action (New-Wrapped (Join-Path $App 'WINDOWSSERV\ops\update.mjs') '') `
  -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)) -Force | Out-Null
Register-ScheduledTask -TaskName 'SomethingWicked-Backup' -Principal $principal -Settings $short `
  -Action (New-Wrapped (Join-Path $App 'WINDOWSSERV\ops\backup.mjs') '') -Trigger (New-ScheduledTaskTrigger -Daily -At '4:15AM') -Force | Out-Null

if ($Duck) {
  # every 5 minutes; does nothing until a real token is in wicked.env
  $duckAction = New-ScheduledTaskAction -Execute $Node -WorkingDirectory $App -Argument "`"$(Join-Path $App 'tools\duckdns.js')`" --env `"$Conf`""
  Register-ScheduledTask -TaskName 'SomethingWicked-DuckDNS' -Principal $principal -Settings $short -Action $duckAction `
    -Trigger (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)) -Force | Out-Null
  Write-Host 'DuckDNS updater task added (every 5 minutes).'
}

if ($QuickTunnel) {
  Step 'Cloudflare quick tunnel (a public https address, no router changes, no domain)'
  if (-not (Have 'cloudflared')) { Winget-Install 'Cloudflare.cloudflared' }
  $cloudflared = $null
  if (Have 'cloudflared') { $cloudflared = (Get-Command cloudflared).Source }
  else { foreach ($c in @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe", "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")) { if (Test-Path $c) { $cloudflared = $c } } }
  if (-not $cloudflared) { Die 'cloudflared installed but was not found. Open a new PowerShell window and run this again.' }
  Write-Host ('cloudflared: ' + $cloudflared)
  if (Test-Path (Join-Path $env:USERPROFILE '.cloudflared\config.yml')) { Write-Host "Note: $env:USERPROFILE\.cloudflared\config.yml exists. cloudflared refuses quick tunnels while it does; rename it if the tunnel never gets an address." -ForegroundColor Yellow }
  Register-ScheduledTask -TaskName 'SomethingWicked-Tunnel' -Principal $principal -Settings $forever `
    -Action (New-Wrapped (Join-Path $App 'WINDOWSSERV\ops\tunnel.mjs') "set `"CLOUDFLARED=$cloudflared`" &&") -Trigger (New-ScheduledTaskTrigger -AtStartup) -Force | Out-Null
  # nothing reaches the game from the network directly any more
  Get-NetFirewallRule -DisplayName 'SomethingWicked LAN' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Write-Host 'Tunnel task added (starts at boot, finds its address, updates the play link).'
}

if ($WakeTime) {
  Step ('Wake this PC every day at ' + $WakeTime.ToString('h:mm tt') + " and keep it up for $AwakeHours hours")
  $wakeSettings = New-ScheduledTaskSettingsSet -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours ([math]::Ceiling($AwakeHours) + 1))
  $wakeAction = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $App `
    -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $App 'WINDOWSSERV\keepawake.ps1')`" -Hours $AwakeHours"
  Register-ScheduledTask -TaskName 'SomethingWicked-Wake' -Principal $principal -Settings $wakeSettings -Action $wakeAction -Trigger (New-ScheduledTaskTrigger -Daily -At $WakeTime) -Force | Out-Null
  # wake timers must be allowed (plugged in) or Windows ignores the task's wake request
  & powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1
  & powercfg /setactive SCHEME_CURRENT
  $standby = (& powercfg /a | Out-String)
  if ($standby -match 'S0 Low Power Idle') { Write-Host 'Note: this PC uses Modern Standby. Some of these PCs ignore wake timers while asleep; test it once (see README).' -ForegroundColor Yellow }
  Write-Host 'Wake task added. Keep the PC plugged in, and set closing the lid to "Do nothing" when plugged in.'
} elseif (Get-ScheduledTask -TaskName 'SomethingWicked-Wake' -ErrorAction SilentlyContinue) {
  Write-Host 'Leaving the existing wake task as it is (run with -WakeAt to change it, or: wicked nowake).'
}

if ($UseCaddy) {
  Step 'Caddy (the web front: HTTPS certificates and the public ports)'
  if (-not (Have 'caddy')) { Winget-Install 'CaddyServer.Caddy' }
  $caddy = $null
  if (Have 'caddy') { $caddy = (Get-Command caddy).Source }
  else { foreach ($c in @("$env:LOCALAPPDATA\Microsoft\WinGet\Links\caddy.exe", 'C:\Program Files\Caddy\caddy.exe')) { if (Test-Path $c) { $caddy = $c } } }
  if (-not $caddy) { Die 'Caddy installed but was not found. Open a new PowerShell window and run this again.' }
  $caddyfile = Join-Path $Root 'Caddyfile'
  $cf = "# SomethingWicked (written by setup.ps1)`r`n{`r`n`tstorage file_system `"$($Root.Replace('\', '/'))/caddy-data`"`r`n}`r`n$Domain {`r`n`tencode gzip`r`n`treverse_proxy 127.0.0.1:$port`r`n}`r`n"
  [IO.File]::WriteAllText($caddyfile, $cf, (New-Object Text.UTF8Encoding $false))
  $caddyAction = New-ScheduledTaskAction -Execute 'cmd.exe' -WorkingDirectory $Root `
    -Argument "/c set `"XDG_DATA_HOME=$Root\caddy-data`" && set `"XDG_CONFIG_HOME=$Root\caddy-config`" && `"$caddy`" run --config `"$caddyfile`" --adapter caddyfile"
  Register-ScheduledTask -TaskName 'SomethingWicked-Caddy' -Principal $principal -Settings $forever -Action $caddyAction -Trigger (New-ScheduledTaskTrigger -AtStartup) -Force | Out-Null
  Get-NetFirewallRule -DisplayName 'SomethingWicked web' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName 'SomethingWicked web' -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow | Out-Null
  Write-Host 'firewall: opened 80 and 443'
} elseif ($QuickTunnel) {
  Write-Host "The tunnel reaches the game at http://127.0.0.1:$port"
} elseif (-not $Public) {
  Get-NetFirewallRule -DisplayName 'SomethingWicked LAN' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName 'SomethingWicked LAN' -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private | Out-Null
  Write-Host "firewall: opened $port for private networks (your home network) only"
} else {
  Write-Host "Skipping Caddy: point your tunnel at http://127.0.0.1:$port"
}

if ($KeepAwake) {
  Step 'Power: never sleep while plugged in'
  & powercfg /change standby-timeout-ac 0
  & powercfg /change hibernate-timeout-ac 0
}

Step 'Starting'
$wasUp = $false
try { $h = Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$port/healthz"; $wasUp = [bool]$h.ok } catch { }
Start-ScheduledTask -TaskName 'SomethingWicked'
if ($wasUp) {
  # already running: restart it (saves first) so it picks up the settings
  New-Item -ItemType File -Force -Path (Join-Path $Root 'state\stop.request') | Out-Null
  Start-Sleep -Seconds 5
}
if ($UseCaddy) { Start-ScheduledTask -TaskName 'SomethingWicked-Caddy' }
$up = $false
for ($i = 0; $i -lt 40; $i++) {
  try { $h = Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$port/healthz"; if ($h.ok) { $up = $true; break } } catch { }
  Start-Sleep -Seconds 1
}
if (-not $up) { Die "The game did not start. Look at $Root\logs\server.log" }
$tunnelUrl = ''
if ($QuickTunnel) {
  # a fresh start picks up new code and settings (it stops any tunnel an earlier run left)
  Stop-ScheduledTask -TaskName 'SomethingWicked-Tunnel' -ErrorAction SilentlyContinue
  Start-ScheduledTask -TaskName 'SomethingWicked-Tunnel'
  $since = (Get-Date).ToUniversalTime()
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    try {
      $t = Get-Content -Raw (Join-Path $Root 'state\tunnel.json') | ConvertFrom-Json
      if ($t.url -and $t.since -and ([datetime]$t.since).ToUniversalTime() -ge $since.AddSeconds(-5)) { $tunnelUrl = $t.url; break }
    } catch { }
  }
  if (-not $tunnelUrl) { Write-Host "The tunnel has no address yet. Look at $Root\logs\tunnel.log (wicked link shows it once it has one)." -ForegroundColor Yellow }
}

$ctl = Join-Path $App 'WINDOWSSERV\wicked.cmd'
Write-Host ''
Write-Host 'Installed. The game answers on this PC.' -ForegroundColor Green
Write-Host ''
if ($Public) { Write-Host "  Players open:   https://$Domain" } elseif ($QuickTunnel) { Write-Host "  Players open:   your GitHub Pages site (its Play button follows the tunnel)"; if ($tunnelUrl) { Write-Host "  Right now:      $tunnelUrl" } } else { Write-Host "  Players open:   http://<this PC's address>:$port   (same Wi-Fi). Find it with: ipconfig" }
Write-Host "  Check on it:    $ctl status"
Write-Host "  Settings:       notepad $Conf   then   $ctl restart"
Write-Host "  Updates:        automatic. Every push to '$Branch' is tested, built and deployed within about a minute."
Write-Host "                  Force one now with: $ctl update"
if ($Public) {
  Write-Host ''
  Write-Host 'Still needed from a human (setup cannot do these for you):'
  Write-Host "  1. The DNS name $Domain must point at this network's public IP."
  if ($UseCaddy) { Write-Host '  2. The router must forward TCP ports 80 and 443 to this PC (give it a fixed LAN address first).' } else { Write-Host '  2. Create the Cloudflare Tunnel and point it at http://localhost:8080 (see README).' }
  Write-Host "  3. Test from a phone on mobile data, not Wi-Fi: open https://$Domain"
}
if ($QuickTunnel) {
  $tok = ''
  foreach ($line in Get-Content $Conf) { if ($line -match '^\s*PLAYLINK_TOKEN\s*=\s*(.*)$') { $tok = $Matches[1].Trim() } }
  if (-not $tok -or $tok -eq 'your-github-token-here') {
    Write-Host ''
    Write-Host 'Play link: one step left, so the landing page follows the tunnel:' -ForegroundColor Yellow
    Write-Host '  1. On github.com: Settings > Developer settings > Fine-grained tokens > Generate new token.'
    Write-Host '     Repository access: only this game repo. Permissions: Contents = Read and write. Nothing else.'
    Write-Host "  2. notepad $Conf   and replace your-github-token-here with the token. Save."
    Write-Host '  3. Stop-ScheduledTask SomethingWicked-Tunnel; Start-ScheduledTask SomethingWicked-Tunnel   (or restart the PC)'
  }
  Write-Host "  See the address and the play link: $ctl link"
}
if ($Duck) {
  Write-Host ''
  Write-Host "DuckDNS: open $Conf in Notepad and replace your-duckdns-token-here with the token from duckdns.org."
  Write-Host "  Check it with: node `"$(Join-Path $App 'tools\duckdns.js')`" --env `"$Conf`"   (it should say $Domain is up to date)"
}
