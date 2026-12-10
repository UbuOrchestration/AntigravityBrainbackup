# configure_tasks.ps1
# Registers Windows Scheduled Task "CuratedRomanceDailyBriefing" to send the standard briefing
# every Tuesday and Thursday at 5:30 PM local time (DST-safe StartBoundary).

$TaskName = "CuratedRomanceDailyBriefing"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = Split-Path -Parent $ScriptDir
$NodeScript = Join-Path $ProjectDir "engine\send_reminder.js"

Write-Host "Registering Windows Scheduled Task '$TaskName' to trigger Tuesday & Thursday at 5:30 PM..."

$Action = New-ScheduledTaskAction -Execute "node.exe" -Argument "`"$NodeScript`""
$Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Thursday -At "5:30PM"
# Strip timezone offset so Windows runs at 5:30 PM local wall-clock time across DST changes
$Trigger.StartBoundary = (Get-Date -Hour 17 -Minute 30 -Second 0).ToString("yyyy-MM-ddTHH:mm:ss")
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

try {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Curated Romance standard partner briefing on Tuesdays and Thursdays at 5:30 PM."
    Write-Host "Successfully registered scheduled task '$TaskName'."
} catch {
    Write-Host "Failed to register scheduled task: $_"
}
