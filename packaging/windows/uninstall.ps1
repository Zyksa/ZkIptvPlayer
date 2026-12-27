# Removes what install.ps1 created. Windows runs it from the list of installed applications.
# ASCII only, for the reason given in install.ps1.
[CmdletBinding()]
param(
    # Empty: the folder this script is in.
    [string]$InstallDir = '',
    [string]$DesktopDir = ([Environment]::GetFolderPath('Desktop')),
    [string]$StartMenuDir = ([Environment]::GetFolderPath('Programs')),
    [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ZkPlayer',
    [int]$Port = 14300,
    [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
# Not a default value above: with -File, PowerShell 5.1 only knows $PSScriptRoot from here on.
if (-not $InstallDir) { $InstallDir = Split-Path -Parent $PSScriptRoot }
# This script is in `app`: last, so that Windows can start it again after a failure.
$entries = 'runtime', 'ZkPlayer.cmd', 'LISEZ-MOI.txt', 'LICENSE', 'app'

function Write-Message([string]$Text, [string]$Color = 'Gray') {
    Write-Host ('  ' + [Net.WebUtility]::HtmlDecode($Text)) -ForegroundColor $Color
}

# These functions are the same in install.ps1.

# An entry of the installation, holding what only ours holds.
function Test-Entry([string]$Folder, [string]$Name) {
    $files = switch ($Name) {
        'runtime' { 'runtime\node.exe' }
        'app' { 'app\version.json', 'app\server\web-server.mjs' }
        default { $Name }
    }
    foreach ($file in $files) {
        if (-not (Test-Path -LiteralPath (Join-Path $Folder $file) -PathType Leaf)) { return $false }
    }
    return $true
}

function Test-ZkPlayerFolder([string]$Path) {
    return (Test-Entry $Path 'ZkPlayer.cmd') -and (Test-Entry $Path 'app')
}

# Folders that an interrupted installation or removal left next to this one.
function Get-Leftovers([string]$Path, [string]$Kind = 'old|new') {
    $parent = [IO.Path]::GetDirectoryName($Path)
    if (-not [IO.Directory]::Exists($parent)) { return }
    $pattern = '^' + [regex]::Escape([IO.Path]::GetFileName($Path)) + "\.[0-9a-f]{8}\.($Kind)$"
    [IO.Directory]::GetDirectories($parent) | Where-Object { [IO.Path]::GetFileName($_) -match $pattern }
}

function Stop-ZkPlayer([int]$Port) {
    $request = @{ Headers = @{ 'X-ZkPlayer' = '1' }; TimeoutSec = 3 }
    $url = "http://127.0.0.1:$Port/api"
    try { $health = Invoke-RestMethod -Uri "$url/health" @request } catch { return }
    if ($health.app -ne 'zkplayer') { return }
    Write-Message 'Fermeture de ZkPlayer...'
    [void](Invoke-RestMethod -Uri "$url/quit" -Method Post @request)
}

# An antivirus, or a program that is closing, can hold a file for a few seconds.
function Invoke-WithRetry([scriptblock]$Action) {
    for ($attempt = 1; ; $attempt++) {
        try { & $Action; return }
        catch {
            if ($attempt -ge 20) { throw }
            Start-Sleep -Milliseconds 400
        }
    }
}

function Move-Entry([string]$From, [string]$To) {
    Invoke-WithRetry {
        if ([IO.Directory]::Exists($From)) { [IO.Directory]::Move($From, $To) } else { [IO.File]::Move($From, $To) }
    }
}

# Puts back the entries that an interruption left in a folder next to this one. Returns whether
# the folder is the one of ZkPlayer: when it is not, nothing has moved.
function Restore-ZkPlayerFolder([string]$Path) {
    $present = @($entries | Where-Object { Test-Path -LiteralPath (Join-Path $Path $_) })
    $missing = @{}
    foreach ($name in $entries) {
        if ($present -contains $name) { continue }
        $from = Get-Leftovers $Path 'old' | Where-Object { Test-Entry $_ $name } | Select-Object -First 1
        if ($from) { $missing[$name] = $from }
    }
    if (-not (Test-ZkPlayerFolder $Path)) {
        foreach ($name in $present) { if (-not (Test-Entry $Path $name)) { return $false } }
        if (-not ($present | Where-Object { 'runtime', 'app', 'ZkPlayer.cmd' -contains $_ })) { return $false }
        # A first installation has nothing to put back. Its folder was empty: nothing else is there.
        $complete = -not ('app', 'ZkPlayer.cmd' | Where-Object { $present -notcontains $_ -and -not $missing[$_] })
        $foreign = Get-ChildItem -LiteralPath $Path -Force | Where-Object { $entries -notcontains $_.Name }
        if ($foreign -and -not $complete) { return $false }
    }
    foreach ($name in $missing.Keys) { Move-Entry (Join-Path $missing[$name] $name) (Join-Path $Path $name) }
    return $true
}

function Remove-Shortcut([string]$Folder, [string]$InstallDir) {
    $path = Join-Path $Folder 'ZkPlayer.lnk'
    if (-not (Test-Path -LiteralPath $path)) { return }
    $target = (New-Object -ComObject Shell.Application).NameSpace($Folder).ParseName('ZkPlayer.lnk').GetLink.Path
    if ($target -eq (Join-Path $InstallDir 'ZkPlayer.cmd')) { [IO.File]::Delete($path) }
}

function Unregister-Uninstaller([string]$Key, [string]$InstallDir) {
    if (-not (Test-Path -LiteralPath $Key)) { return }
    if ((Get-ItemProperty -LiteralPath $Key).InstallLocation -eq $InstallDir) { Remove-Item -LiteralPath $Key }
}

$failed = $false
try {
    $paths = $ExecutionContext.SessionState.Path
    $InstallDir = $paths.GetUnresolvedProviderPathFromPSPath($InstallDir).TrimEnd('\')
    if (-not (Restore-ZkPlayerFolder $InstallDir)) { throw "Ce dossier n'est pas celui de ZkPlayer : $InstallDir" }
    # Windows does not delete the current folder of a running program.
    [Environment]::CurrentDirectory = [IO.Path]::GetTempPath()

    Stop-ZkPlayer $Port
    foreach ($folder in $DesktopDir, $StartMenuDir) {
        if ($folder) { Remove-Shortcut $paths.GetUnresolvedProviderPathFromPSPath($folder) $InstallDir }
    }
    # Moved away before being deleted: an entry with a file in use stays whole, and this can run again.
    $trash = "$InstallDir.$([Guid]::NewGuid().ToString('N').Substring(0, 8)).old"
    [void][IO.Directory]::CreateDirectory($trash)
    foreach ($name in $entries) {
        if (Test-Path -LiteralPath (Join-Path $InstallDir $name)) { Move-Entry (Join-Path $InstallDir $name) (Join-Path $trash $name) }
    }
    if ($UninstallKey) { Unregister-Uninstaller $UninstallKey $InstallDir }

    if (Get-ChildItem -LiteralPath $InstallDir -Force | Select-Object -First 1) {
        Write-Message "D'autres fichiers se trouvent dans ce dossier, ils sont conserv&eacute;s : $InstallDir" 'Yellow'
    }
    else { [IO.Directory]::Delete($InstallDir) }
    foreach ($folder in @(Get-Leftovers $InstallDir)) {
        # Unlike Remove-Item in PowerShell 5.1, does not enter the folders behind links.
        try { Invoke-WithRetry { [IO.Directory]::Delete($folder, $true) } }
        catch { Write-Message "Ce dossier temporaire peut &ecirc;tre supprim&eacute; : $folder" 'Yellow' }
    }
    Write-Message 'ZkPlayer est d&eacute;sinstall&eacute;. Vos favoris et votre historique restent dans votre navigateur.' 'Green'
}
catch {
    $failed = $true
    Write-Message ([Net.WebUtility]::HtmlEncode($_.Exception.Message)) 'Red'
}
if (-not $Quiet) { [void](Read-Host ([Net.WebUtility]::HtmlDecode('  Appuyez sur Entr&eacute;e pour fermer'))) }
if ($failed) { exit 1 }
