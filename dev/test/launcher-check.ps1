# Checks "Start RD-8.bat" on Windows: that it finds Open Stage Control in the usual places
# and starts it with the right arguments. Nothing real is started: a small stand-in program
# takes the place of open-stage-control.exe and writes down the arguments it was given.
#
# Run with Windows PowerShell (the one that ships with Windows):
#   powershell -NoProfile -ExecutionPolicy Bypass -File dev\test\launcher-check.ps1

$ErrorActionPreference = 'Stop'
$repo    = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$payload = Join-Path $repo 'Scripts\RD-8'
$tmpRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
# spaces and parentheses in the path on purpose: user names such as "Jo (Studio)" must work
$work    = Join-Path $tmpRoot ('rd8 launcher test (' + [Guid]::NewGuid().ToString('N').Substring(0, 8) + ')')
New-Item -ItemType Directory -Path $work | Out-Null

$script:pass = 0; $script:fail = 0
function Check([string]$name, [bool]$cond, [string]$detail) {
    if ($cond) { $script:pass++; Write-Host "  ok   $name" }
    else { $script:fail++; Write-Host "  FAIL $name  ->  $detail" }
}

# --- the stand-in for open-stage-control.exe: writes its arguments, one per line, to args.txt beside itself
$stub = Join-Path $work 'stub.exe'
Add-Type -OutputAssembly $stub -OutputType ConsoleApplication -TypeDefinition @'
using System;
using System.IO;
using System.Reflection;
public static class Stub {
    public static int Main(string[] args) {
        string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        File.WriteAllLines(Path.Combine(dir, "args.txt"), args);
        return 0;
    }
}
'@

function New-Profile([string]$name) {
    $p = Join-Path $work $name
    foreach ($d in 'Downloads', 'Desktop', 'Documents') { New-Item -ItemType Directory -Path (Join-Path $p $d) -Force | Out-Null }
    return $p
}
function Add-Osc([string]$folder) {
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    Copy-Item -LiteralPath $stub -Destination (Join-Path $folder 'open-stage-control.exe')
}
# a copy of the installed folder, where it would sit inside REAPER's resource folder
function New-Deck([string]$userProfile) {
    $d = Join-Path $userProfile 'AppData\Roaming\REAPER\Scripts\RD-8'
    New-Item -ItemType Directory -Path $d -Force | Out-Null
    Get-ChildItem -LiteralPath $payload -File | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $d }
    return $d
}
function Run-Bat([string]$userProfile, [string]$bat, [switch]$Launch) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $env:ComSpec
    $psi.Arguments = '/d /s /c ""' + $bat + '""'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.RedirectStandardInput = $true
    $psi.EnvironmentVariables['USERPROFILE'] = $userProfile
    if ($Launch) { $psi.EnvironmentVariables.Remove('RD8_CHECK') } else { $psi.EnvironmentVariables['RD8_CHECK'] = '1' }
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.StandardInput.Close()                       # a "pause" in the script then returns at once instead of waiting
    $errTask = $p.StandardError.ReadToEndAsync()
    $out = $p.StandardOutput.ReadToEnd()
    if (-not $p.WaitForExit(30000)) { try { $p.Kill() } catch {} ; return @{ Out = 'TIMED OUT ' + $out; Code = -999 } }
    return @{ Out = ($out + $errTask.Result).Trim(); Code = $p.ExitCode }
}
function Ends([string]$text, [string]$tail) { return $text.EndsWith($tail, [StringComparison]::OrdinalIgnoreCase) }
function Show($r) { return ('[exit ' + $r.Code + '] ' + $r.Out) }

Write-Host 'where Open Stage Control is looked for'

$p = New-Profile 'flat'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Downloads\open-stage-control_1.31.2_win32-x64')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'Downloads, unzipped in place' ($r.Code -eq 0 -and $r.Out.StartsWith('OSC_EXE=') -and (Ends $r.Out '\flat\Downloads\open-stage-control_1.31.2_win32-x64\open-stage-control.exe')) (Show $r)

$p = New-Profile 'nested'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Downloads\open-stage-control_1.31.2_win32-x64\open-stage-control_1.31.2_win32-x64')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'Downloads, unzipped with "Extract All" (folder inside a folder)' ($r.Code -eq 0 -and (Ends $r.Out '\nested\Downloads\open-stage-control_1.31.2_win32-x64\open-stage-control_1.31.2_win32-x64\open-stage-control.exe')) (Show $r)

$p = New-Profile 'newer'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Downloads\open-stage-control_2.0.0_win32-x64')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'a different version number in the folder name' ($r.Code -eq 0 -and (Ends $r.Out '\newer\Downloads\open-stage-control_2.0.0_win32-x64\open-stage-control.exe')) (Show $r)

$p = New-Profile 'desktop'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Desktop\open-stage-control_1.31.2_win32-x64')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'Desktop' ($r.Code -eq 0 -and (Ends $r.Out '\desktop\Desktop\open-stage-control_1.31.2_win32-x64\open-stage-control.exe')) (Show $r)

$p = New-Profile 'documents'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Documents\open-stage-control')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'Documents, folder renamed to plain "open-stage-control"' ($r.Code -eq 0 -and (Ends $r.Out '\documents\Documents\open-stage-control\open-stage-control.exe')) (Show $r)

$p = New-Profile 'beside'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Downloads\open-stage-control_1.31.2_win32-x64')
Add-Osc (Join-Path $deck 'open-stage-control_1.31.2_win32-x64')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'a copy next to the launcher wins over Downloads' ($r.Code -eq 0 -and (Ends $r.Out '\RD-8\open-stage-control_1.31.2_win32-x64\open-stage-control.exe')) (Show $r)

$p = New-Profile 'manual'; $deck = New-Deck $p
$custom = Join-Path $p 'Apps & Tools\osc\open-stage-control.exe'
Add-Osc (Split-Path $custom)
$bat = Join-Path $deck 'Start RD-8.bat'
$text = [IO.File]::ReadAllText($bat)
$edited = $text.Replace('set "OSC_EXE="', 'set "OSC_EXE=' + $custom + '"')
Check 'the launcher has the line a user edits' ($edited -ne $text) 'set "OSC_EXE=" not found in the file'
[IO.File]::WriteAllText($bat, $edited, [Text.Encoding]::Default)
$r = Run-Bat $p $bat
Check 'a path typed into the file is used (with a space and an ampersand in it)' ($r.Code -eq 0 -and (Ends $r.Out '\manual\Apps & Tools\osc\open-stage-control.exe')) (Show $r)

Write-Host 'when something is missing'

$p = New-Profile 'none'; $deck = New-Deck $p
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'no Open Stage Control: says so, gives the download page, exit code 1' ($r.Code -eq 1 -and $r.Out -match 'Open Stage Control was not found' -and $r.Out -match 'openstagecontrol\.ammd\.net/download') (Show $r)

$p = New-Profile 'nofiles'; $deck = New-Deck $p
Add-Osc (Join-Path $p 'Downloads\open-stage-control_1.31.2_win32-x64')
Remove-Item -LiteralPath (Join-Path $deck 'rd8-session.json')
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat')
Check 'layout file missing: says so, exit code 2' ($r.Code -eq 2 -and $r.Out -match 'must be in the same') (Show $r)

Write-Host 'a real start'

$p = New-Profile 'Jo (Studio) Smith'; $deck = New-Deck $p
$oscDir = Join-Path $p 'Downloads\open-stage-control_1.31.2_win32-x64\open-stage-control_1.31.2_win32-x64'
Add-Osc $oscDir
$r = Run-Bat $p (Join-Path $deck 'Start RD-8.bat') -Launch
Check 'the launcher exits cleanly' ($r.Code -eq 0) (Show $r)
$argsFile = Join-Path $oscDir 'args.txt'
for ($i = 0; $i -lt 40 -and -not (Test-Path -LiteralPath $argsFile); $i++) { Start-Sleep -Milliseconds 500 }
if (Test-Path -LiteralPath $argsFile) {
    Start-Sleep -Milliseconds 500
    $a = @(Get-Content -LiteralPath $argsFile)
    $joined = $a -join ' | '
    Check 'Open Stage Control was started with 13 arguments' ($a.Count -eq 13) $joined
    if ($a.Count -eq 13) {
        Check 'argument order: -- --load X --custom-module X --theme X --port N --osc-port N --client-options X' `
            ($a[0] -eq '--' -and $a[1] -eq '--load' -and $a[3] -eq '--custom-module' -and $a[5] -eq '--theme' -and $a[7] -eq '--port' -and $a[9] -eq '--osc-port' -and $a[11] -eq '--client-options') $joined
        Check 'layout, module and theme are the files beside the launcher, each passed as one argument' `
            ((Ends $a[2] '\Jo (Studio) Smith\AppData\Roaming\REAPER\Scripts\RD-8\rd8-session.json') -and (Ends $a[4] '\RD-8\rd8-module.js') -and (Ends $a[6] '\RD-8\rd8-theme.css') -and (Test-Path -LiteralPath $a[2]) -and (Test-Path -LiteralPath $a[4]) -and (Test-Path -LiteralPath $a[6])) $joined
        Check 'web port 8580, OSC port 9000, hdpi=1' ($a[8] -eq '8580' -and $a[10] -eq '9000' -and $a[12] -eq 'hdpi=1') $joined
    }
} else {
    Check 'Open Stage Control was started' $false 'the stand-in program never ran (no args.txt)'
}

Write-Host ''
Write-Host "$($script:pass) passed, $($script:fail) failed"
try { Remove-Item -LiteralPath $work -Recurse -Force } catch {}
if ($script:fail -gt 0) { exit 1 } else { exit 0 }
