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
  # Public behind a Cloudflare Tunnel (no router changes):
  powershell -ExecutionPolicy Bypass -File .\WINDOWSSERV\setup.ps1 -Domain play.example.com -NoCaddy

 .NOTES
  Run it from an Administrator PowerShell. Options:
   -Domain NAME   the address players type (leave out for LAN only)
   -Repo URL      git address to deploy from (default: this checkout's origin)
   -Branch NAME   branch to follow (default main)
   -NoCaddy       do not install the web front (a tunnel does HTTPS)
   -KeepAwake     stop this PC from sleeping while plugged in
   -Root PATH     where to install (default C:\SomethingWicked)
#>
param(
  [string]$Domain = '',
  [string]$Repo = '',
  [string]$Branch = 'main',
  [string]$Root = 'C:\SomethingWicked',
  [switch]$NoCaddy,
  [switch]$KeepAwake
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

Step "Settings file $Conf"
if (Test-Path $Conf) {
  Write-Host 'already there: leaving it alone'
} else {
  $hostIp = if ($UseCaddy -or $NoCaddy) { '127.0.0.1' } else { '0.0.0.0' }
  $origins = if ($Public) { "https://$Domain" } else { '' }
  # behind Caddy or a tunnel, the proxy knows each player's real address
  $trustProxy = if ($UseCaddy -or $NoCaddy) { '1' } else { '0' }
  $t = Get-Content -Raw (Join-Path $App 'WINDOWSSERV\wicked.env.example')
  $t = $t.Replace('@DOMAIN@', $Domain).Replace('@REPO@', $Repo).Replace('@BRANCH@', $Branch).Replace('@HOST@', $hostIp).Replace('@ROOT@', $Root).Replace('@ORIGINS@', $origins).Replace('@TRUST_PROXY@', $trustProxy).Replace('@DUCKDNS_DOMAIN@', $Duck)
  [IO.File]::WriteAllText($Conf, $t, (New-Object Text.UTF8Encoding $false))
  Write-Host "written (edit it with Notepad, then run: wicked restart)"
}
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
Start-ScheduledTask -TaskName 'SomethingWicked'
if ($UseCaddy) { Start-ScheduledTask -TaskName 'SomethingWicked-Caddy' }
$up = $false
for ($i = 0; $i -lt 40; $i++) {
  try { $h = Invoke-RestMethod -UseBasicParsing -TimeoutSec 2 -Uri "http://127.0.0.1:$port/healthz"; if ($h.ok) { $up = $true; break } } catch { }
  Start-Sleep -Seconds 1
}
if (-not $up) { Die "The game did not start. Look at $Root\logs\server.log" }

$ctl = Join-Path $App 'WINDOWSSERV\wicked.cmd'
Write-Host ''
Write-Host 'Installed. The game answers on this PC.' -ForegroundColor Green
Write-Host ''
if ($Public) { Write-Host "  Players open:   https://$Domain" } else { Write-Host "  Players open:   http://<this PC's address>:$port   (same Wi-Fi). Find it with: ipconfig" }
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
if ($Duck) {
  Write-Host ''
  Write-Host "DuckDNS: open $Conf in Notepad and replace your-duckdns-token-here with the token from duckdns.org."
  Write-Host "  Check it with: node `"$(Join-Path $App 'tools\duckdns.js')`" --env `"$Conf`"   (it should say $Domain is up to date)"
}
