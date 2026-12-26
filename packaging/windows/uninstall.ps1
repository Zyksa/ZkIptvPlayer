# Removes what install.ps1 created. Windows runs it from the list of installed applications.
# ASCII only, for the reason given in install.ps1.
[CmdletBinding()]
param(
    [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
    [string]$DesktopDir = ([Environment]::GetFolderPath('Desktop')),
    [string]$StartMenuDir = ([Environment]::GetFolderPath('Programs')),
    [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ZkPlayer',
    [int]$Port = 14300,
    [switch]$Quiet
)

$ErrorActionPreference = 'Stop'

function Write-Message([string]$Text, [string]$Color = 'Gray') {
    Write-Host ('  ' + [Net.WebUtility]::HtmlDecode($Text)) -ForegroundColor $Color
}

function Test-ZkPlayerFolder([string]$Path) {
    foreach ($name in 'ZkPlayer.cmd', 'app\version.json', 'app\server\web-server.mjs') {
        if (-not (Test-Path -LiteralPath (Join-Path $Path $name) -PathType Leaf)) { return $false }
    }
    return $true
}

function Stop-ZkPlayer([int]$Port) {
    $request = @{ Headers = @{ 'X-ZkPlayer' = '1' }; TimeoutSec = 3 }
    $url = "http://127.0.0.1:$Port/api"
    try { $health = Invoke-RestMethod -Uri "$url/health" @request } catch { return }
    if ($health.app -ne 'zkplayer') { return }
    Write-Message 'Fermeture de ZkPlayer...'
    [void](Invoke-RestMethod -Uri "$url/quit" -Method Post @request)
}

# A program that is closing can hold a file for a few seconds.
function Remove-Entry([string]$Path) {
    for ($attempt = 1; ; $attempt++) {
        try {
            # Unlike Remove-Item in PowerShell 5.1, does not enter the folders behind links.
            if ([IO.Directory]::Exists($Path)) { [IO.Directory]::Delete($Path, $true) } else { [IO.File]::Delete($Path) }
            return
        }
        catch {
            if ($attempt -ge 20) { throw }
            Start-Sleep -Milliseconds 400
        }
    }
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
    if (-not (Test-ZkPlayerFolder $InstallDir)) { throw "Ce dossier n'est pas celui de ZkPlayer : $InstallDir" }
    # Windows does not delete the current folder of a running program.
    [Environment]::CurrentDirectory = [IO.Path]::GetTempPath()

    Stop-ZkPlayer $Port
    foreach ($folder in $DesktopDir, $StartMenuDir) {
        if ($folder) { Remove-Shortcut $paths.GetUnresolvedProviderPathFromPSPath($folder) $InstallDir }
    }
    # The files that identify the folder go last, so that a failed removal can be run again.
    foreach ($name in 'runtime', 'LISEZ-MOI.txt', 'LICENSE', 'app', 'ZkPlayer.cmd') { Remove-Entry (Join-Path $InstallDir $name) }
    if ($UninstallKey) { Unregister-Uninstaller $UninstallKey $InstallDir }

    if (Get-ChildItem -LiteralPath $InstallDir -Force | Select-Object -First 1) {
        Write-Message "D'autres fichiers se trouvent dans ce dossier, ils sont conserv&eacute;s : $InstallDir" 'Yellow'
    }
    else { [IO.Directory]::Delete($InstallDir) }
    Write-Message 'ZkPlayer est d&eacute;sinstall&eacute;. Vos favoris et votre historique restent dans votre navigateur.' 'Green'
}
catch {
    $failed = $true
    Write-Message ([Net.WebUtility]::HtmlEncode($_.Exception.Message)) 'Red'
}
if (-not $Quiet) { [void](Read-Host ([Net.WebUtility]::HtmlDecode('  Appuyez sur Entr&eacute;e pour fermer'))) }
if ($failed) { exit 1 }
