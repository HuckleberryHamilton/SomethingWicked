# Control the installed SomethingWicked server.
#   wicked status | update | backup | restart | pause | resume | logs | uninstall
param([Parameter(Position = 0)][string]$Command = 'status')
$PSDefaultParameterValues['*:ErrorAction'] = 'Stop'
$Root = if ($env:WICKED_HOME) { $env:WICKED_HOME } else { 'C:\SomethingWicked' }
$env:WICKED_HOME = $Root
$ops = Join-Path $Root 'app\WINDOWSSERV\ops'
$state = Join-Path $Root 'state'
$tasks = @('SomethingWicked', 'SomethingWicked-Update', 'SomethingWicked-Backup', 'SomethingWicked-Caddy')

function Task-Do($verb) {
  foreach ($t in $tasks) {
    if (Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue) { & $verb $t }
  }
}

switch ($Command) {
  'status'  { & node (Join-Path $ops 'status.mjs') }
  'update'  { & node (Join-Path $ops 'update.mjs') --force }
  'backup'  { & node (Join-Path $ops 'backup.mjs') }
  'restart' { New-Item -ItemType File -Force -Path (Join-Path $state 'stop.request') | Out-Null; Write-Host 'Asked the game to save and restart. It is back in a few seconds.' }
  'logs'    { Get-Content -Path (Join-Path $Root 'logs\server.log') -Tail 40 -Wait }
  'pause' {
    New-Item -ItemType File -Force -Path (Join-Path $state 'halt') | Out-Null
    New-Item -ItemType File -Force -Path (Join-Path $state 'stop.request') | Out-Null
    Disable-ScheduledTask -TaskName 'SomethingWicked-Update' | Out-Null
    Write-Host 'Paused: the game is stopping and auto-update is off. "wicked resume" turns both back on.'
  }
  'resume' {
    Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $state 'halt')
    Enable-ScheduledTask -TaskName 'SomethingWicked-Update' | Out-Null
    Start-ScheduledTask -TaskName 'SomethingWicked'
    Write-Host 'Resumed.'
  }
  'uninstall' {
    New-Item -ItemType File -Force -Path (Join-Path $state 'halt') | Out-Null
    New-Item -ItemType File -Force -Path (Join-Path $state 'stop.request') | Out-Null
    Start-Sleep -Seconds 4
    foreach ($t in $tasks) { if (Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName $t -Confirm:$false } }
    Get-NetFirewallRule -DisplayName 'SomethingWicked*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    Write-Host "Removed the scheduled tasks and firewall rules. Your saves and backups are still in $Root. Delete that folder yourself when you are sure."
  }
  default { Write-Host 'Usage: wicked status | update | backup | restart | pause | resume | logs | uninstall' }
}
