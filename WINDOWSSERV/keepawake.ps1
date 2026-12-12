<#
 .SYNOPSIS
  Keep this PC from going back to sleep on its own for a few hours.
  Run by the "SomethingWicked-Wake" task (setup.ps1 -WakeAt), which wakes the
  PC at the set time. Without this, Windows puts a PC that a timer woke back
  to sleep after about two minutes.

  It only stops idle sleep. Closing the lid (if set to sleep), choosing Sleep
  from the Start menu, or the battery running low still put the PC to sleep.
#>
param([double]$Hours = 14)
Add-Type -Namespace Wicked -Name Power -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
'@
# ES_CONTINUOUS (0x80000000) | ES_SYSTEM_REQUIRED (0x00000001): stay awake until this process ends
[void][Wicked.Power]::SetThreadExecutionState([uint32]2147483649)
Start-Sleep -Seconds ([int]($Hours * 3600))
[void][Wicked.Power]::SetThreadExecutionState([uint32]2147483648)
