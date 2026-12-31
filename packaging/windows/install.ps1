# Installs or updates ZkPlayer for the current user, without administrator rights, then VLC when it is missing:
#   irm https://github.com/Zyksa/ZkIptvPlayer/raw/main/install.ps1 | iex
#
# This file must stay in ASCII, hence the HTML entities in the messages: PowerShell 5.1 reads a file
# without byte order mark as ANSI, and `iex` fails on a text that starts with one.
[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\ZkPlayer'),
    # Archive already on this computer, with SHA256SUMS in the same folder. Without it, the latest release.
    [string]$Archive = '',
    [string]$DesktopDir = ([Environment]::GetFolderPath('Desktop')),
    [string]$StartMenuDir = ([Environment]::GetFolderPath('Programs')),
    # Empty: does not declare the application in Windows.
    [string]$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ZkPlayer',
    [int]$Port = 14300,
    [string]$ReleasesUrl = 'https://github.com/Zyksa/ZkIptvPlayer/releases',
    # Does not install VLC and opens nothing.
    [switch]$Quiet,
    # Run by ZkPlayer itself, see server/update.mjs: replaces its files, then starts it again in any case,
    # without the browser since its page is waiting. Leaves the shortcuts as the user arranged them,
    # and deletes the archive.
    [switch]$Update
)

# In a child scope: from memory, this script shares the session of the user.
& {
    $ErrorActionPreference = 'Stop'
    # In Windows PowerShell, the progress bar makes downloads many times slower.
    $ProgressPreference = 'SilentlyContinue'

    # The folder may hold other files, which are not ours. The program comes first: it is the most
    # likely to be in use, and nothing has moved yet when it is.
    $entries = 'runtime', 'app', 'ZkPlayer.cmd', 'LISEZ-MOI.txt', 'LICENSE'

    function Write-Message([string]$Text, [string]$Color = 'Gray') {
        Write-Host ('  ' + [Net.WebUtility]::HtmlDecode($Text)) -ForegroundColor $Color
    }

    function Stop-Install([string]$Text) {
        throw [Net.WebUtility]::HtmlDecode($Text)
    }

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

    function Get-Sha256([string]$Path) {
        $stream = [IO.File]::OpenRead($Path)
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
        finally { $stream.Dispose(); $sha.Dispose() }
    }

    # Returns the first web archive listed in SHA256SUMS, or the one named $Name.
    function Find-Checksum([string]$Path, [string]$Name = '') {
        foreach ($line in [IO.File]::ReadAllLines($Path)) {
            if ($line -notmatch '^([0-9a-fA-F]{64}) [ *](ZkPlayer-web-(\d+\.\d+\.\d+[\w.-]*)-windows-x64\.zip)$') { continue }
            if ($Name -and $Matches[2] -ne $Name) { continue }
            return @{ Sha256 = $Matches[1].ToLowerInvariant(); Name = $Matches[2]; Version = $Matches[3] }
        }
        Stop-Install 'L''archive de ZkPlayer ne figure pas dans le fichier SHA256SUMS.'
    }

    function Save-File([string]$Url, [string]$Path) {
        try { Invoke-WebRequest -Uri $Url -OutFile $Path -UseBasicParsing -TimeoutSec 60 }
        catch {
            Stop-Install "T&eacute;l&eacute;chargement impossible depuis GitHub. V&eacute;rifiez votre connexion Internet, puis relancez la commande.`n  $Url`n  $($_.Exception.Message)"
        }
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

    # Replaces the entries one by one: stopped at any moment, it leaves at most one missing.
    function Switch-Version([string]$Source, [string]$Target, [string]$Backup) {
        $updating = [bool]($entries | Where-Object { Test-Path -LiteralPath (Join-Path $Target $_) })
        $saved = New-Object Collections.Generic.List[string]
        $placed = New-Object Collections.Generic.List[string]
        try {
            foreach ($name in $entries) {
                if (Test-Path -LiteralPath (Join-Path $Target $name)) {
                    Move-Entry (Join-Path $Target $name) (Join-Path $Backup $name)
                    $saved.Add($name)
                }
                Move-Entry (Join-Path $Source $name) (Join-Path $Target $name)
                $placed.Add($name)
            }
        }
        catch {
            $reason = $_.Exception.Message
            foreach ($name in $placed) { Move-Entry (Join-Path $Target $name) (Join-Path $Source $name) }
            foreach ($name in $saved) { Move-Entry (Join-Path $Backup $name) (Join-Path $Target $name) }
            if (-not $updating) { Stop-Install "Les fichiers n'ont pas pu &ecirc;tre copi&eacute;s.`n  $reason" }
            Stop-Install "Un fichier de ZkPlayer est utilis&eacute; par un autre programme. La version pr&eacute;c&eacute;dente est toujours en place. Fermez ZkPlayer, puis relancez l'installation.`n  $reason"
        }
    }

    function Stop-ZkPlayer([int]$Port) {
        $request = @{ Headers = @{ 'X-ZkPlayer' = '1' }; TimeoutSec = 3 }
        $url = "http://127.0.0.1:$Port/api"
        try { $health = Invoke-RestMethod -Uri "$url/health" @request } catch { return }
        if ($health.app -ne 'zkplayer') { return }
        Write-Message 'Fermeture de ZkPlayer...'
        [void](Invoke-RestMethod -Uri "$url/quit" -Method Post @request)
        for ($attempt = 0; $attempt -lt 40; $attempt++) {
            Start-Sleep -Milliseconds 250
            try { [void](Invoke-RestMethod -Uri "$url/health" @request) } catch { return }
        }
    }

    # WScript.Shell would be simpler, but it loses the characters missing from the code page of
    # Windows, for example in the name of the user.
    function New-Shortcut([string]$Folder, [string]$InstallDir) {
        $path = Join-Path $Folder 'ZkPlayer.lnk'
        $target = Join-Path $InstallDir 'ZkPlayer.cmd'
        try {
            $shell = New-Object -ComObject Shell.Application
            if (Test-Path -LiteralPath $path) {
                $current = $shell.NameSpace($Folder).ParseName('ZkPlayer.lnk').GetLink.Path
                if ($current -and $current -ne $target -and (Test-Path -LiteralPath $current)) {
                    Write-Message "Un raccourci ZkPlayer vers un autre programme existe d&eacute;j&agrave;, il est conserv&eacute; : $path" 'Yellow'
                    return
                }
            }
            [IO.File]::WriteAllBytes($path, (New-Object byte[] 0))
            $link = $shell.NameSpace($Folder).ParseName('ZkPlayer.lnk').GetLink
            $link.Path = $target
            $link.Arguments = '--window'
            $link.WorkingDirectory = $env:USERPROFILE
            $link.ShowCommand = 7
            $link.SetIconLocation((Join-Path $InstallDir 'app\zkplayer.ico'), 0)
            $link.Save()
        }
        catch {
            Write-Message "Le raccourci n'a pas pu &ecirc;tre cr&eacute;&eacute; : $path. $($_.Exception.Message)" 'Yellow'
        }
    }

    function Register-Uninstaller([string]$Key, [string]$InstallDir, [string]$Version) {
        $command = "`"$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe`" -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $InstallDir 'app\uninstall.ps1')`""
        $size = (Get-ChildItem -LiteralPath $InstallDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
        $values = @{
            DisplayName = 'ZkPlayer'
            DisplayVersion = $Version
            DisplayIcon = Join-Path $InstallDir 'app\zkplayer.ico'
            Publisher = 'Zyksa'
            URLInfoAbout = 'https://github.com/Zyksa/ZkIptvPlayer'
            InstallLocation = $InstallDir
            UninstallString = $command
            QuietUninstallString = "$command -Quiet"
            EstimatedSize = [int]($size / 1KB)
            NoModify = 1
            NoRepair = 1
        }
        try {
            [void](New-Item -Path $Key -Force)
            foreach ($name in $values.Keys) {
                $type = if ($values[$name] -is [int]) { 'DWord' } else { 'String' }
                [void](New-ItemProperty -Path $Key -Name $name -Value $values[$name] -PropertyType $type -Force)
            }
        }
        catch {
            Write-Message "ZkPlayer n'a pas pu &ecirc;tre ajout&eacute; aux applications install&eacute;es de Windows. $($_.Exception.Message)" 'Yellow'
        }
    }

    function Test-Vlc {
        $folders = @($env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'VideoLAN\VLC' }
        foreach ($view in 'Registry64', 'Registry32') {
            $root = [Microsoft.Win32.RegistryKey]::OpenBaseKey('LocalMachine', $view)
            $key = $root.OpenSubKey('SOFTWARE\VideoLAN\VLC')
            if ($key) { $folders += [string]$key.GetValue('InstallDir'); $key.Dispose() }
            $root.Dispose()
        }
        foreach ($folder in $folders) {
            if ($folder -and (Test-Path -LiteralPath (Join-Path $folder 'vlc.exe') -PathType Leaf)) { return $true }
        }
        return $false
    }

    function Start-ZkPlayer([string]$InstallDir, [int]$Port, [string]$Arguments) {
        if ($Port -ne 14300) { $env:PORT = $Port }
        Start-Process -FilePath (Join-Path $InstallDir 'ZkPlayer.cmd') -ArgumentList $Arguments -WorkingDirectory $env:USERPROFILE -WindowStyle Minimized
    }

    # With winget, the tool of Windows, which checks what it downloads. Windows asks for the administrator rights.
    function Install-Vlc {
        $winget = Get-Command 'winget.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($winget) {
            Write-Message 'Installation de VLC, qui lit les vid&eacute;os. Acceptez la demande de Windows...'
            $arguments = 'install --id VideoLAN.VLC --exact --source winget'
            # ZkPlayer is installed: a failure here must not say otherwise.
            try { Start-Process -FilePath $winget.Source -ArgumentList $arguments -NoNewWindow -Wait } catch { }
        }
        if (-not (Test-Vlc)) {
            Write-Message 'VLC manque encore, et ZkPlayer en a besoin pour lire les vid&eacute;os. Installez-le depuis https://www.videolan.org/vlc/' 'Yellow'
        }
    }

    $temporary = @()
    $downloaded = @()
    $failed = $false
    $stopped = $false
    try {
        if (-not [Environment]::Is64BitOperatingSystem) { Stop-Install 'ZkPlayer demande une version 64 bits de Windows.' }

        # PowerShell and .NET do not share their current folder.
        $paths = $ExecutionContext.SessionState.Path
        $InstallDir = $paths.GetUnresolvedProviderPathFromPSPath($InstallDir).TrimEnd('\')
        $known = Restore-ZkPlayerFolder $InstallDir
        if (-not $known -and (Test-Path -LiteralPath $InstallDir) -and (Get-ChildItem -LiteralPath $InstallDir -Force | Select-Object -First 1)) {
            Stop-Install "Ce dossier contient autre chose que ZkPlayer, rien n'a &eacute;t&eacute; modifi&eacute; : $InstallDir"
        }

        # Next to the installation: moving a folder only works within one drive.
        $id = [Guid]::NewGuid().ToString('N').Substring(0, 8)
        $download = Join-Path ([IO.Path]::GetTempPath()) "ZkPlayer-$id"
        $staging = "$InstallDir.$id.new"
        $backup = "$InstallDir.$id.old"
        $temporary = @($download, $staging)

        if ($Archive) {
            $Archive = $paths.GetUnresolvedProviderPathFromPSPath($Archive)
            $checksums = Join-Path (Split-Path -Parent $Archive) 'SHA256SUMS'
            foreach ($file in $Archive, $checksums) {
                if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { Stop-Install "Fichier introuvable : $file" }
            }
            $expected = Find-Checksum $checksums (Split-Path -Leaf $Archive)
            if ($Update) { $downloaded = $Archive, $checksums }
        }
        else {
            # Older versions of Windows 10 do not offer TLS 1.2 by default, and GitHub requires it.
            [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
            [void][IO.Directory]::CreateDirectory($download)
            $checksums = Join-Path $download 'SHA256SUMS'
            Save-File "$ReleasesUrl/latest/download/SHA256SUMS" $checksums
            $expected = Find-Checksum $checksums
            Write-Message "T&eacute;l&eacute;chargement de ZkPlayer $($expected.Version)..."
            $Archive = Join-Path $download $expected.Name
            Save-File "$ReleasesUrl/download/v$($expected.Version)/$($expected.Name)" $Archive
        }

        Write-Message 'V&eacute;rification...'
        if ((Get-Sha256 $Archive) -ne $expected.Sha256) {
            Stop-Install "L'empreinte de l'archive ne correspond pas : le t&eacute;l&eacute;chargement est ab&icirc;m&eacute; ou le fichier a &eacute;t&eacute; modifi&eacute;. Rien n'a &eacute;t&eacute; install&eacute;."
        }
        [void][IO.Directory]::CreateDirectory($staging)
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($Archive, $staging)
        $source = Join-Path $staging 'ZkPlayer'
        $node = Join-Path $source 'runtime\node.exe'
        if (-not (Test-ZkPlayerFolder $source) -or -not (Test-Path -LiteralPath $node)) { Stop-Install "L'archive est incompl&egrave;te." }
        # By its path: a terminal opened from PowerShell 7 finds the module of that version first, which
        # Windows PowerShell cannot load.
        Import-Module (Join-Path $PSHOME 'Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1')
        $signature = Get-AuthenticodeSignature -LiteralPath $node
        if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )O=OpenJS Foundation(,|$)') {
            Stop-Install "La signature de node.exe n'est pas valide. Rien n'a &eacute;t&eacute; install&eacute;."
        }

        $stopped = $true
        Stop-ZkPlayer $Port
        Write-Message 'Installation...'
        foreach ($folder in $InstallDir, $backup) { [void][IO.Directory]::CreateDirectory($folder) }
        try { Switch-Version $source $InstallDir $backup }
        catch {
            # Not recursive: files that could not be restored must survive.
            try { [IO.Directory]::Delete($backup) }
            catch { Write-Message "L'ancienne version se trouve dans : $backup" 'Yellow' }
            throw
        }
        # With what interrupted installations left.
        $temporary += @(Get-Leftovers $InstallDir)

        foreach ($folder in $DesktopDir, $StartMenuDir) {
            if ($folder -and -not $Update) { New-Shortcut $paths.GetUnresolvedProviderPathFromPSPath($folder) $InstallDir }
        }
        # A ZkPlayer extracted by hand is not declared in Windows, and stays so.
        $declared = $UninstallKey -and (-not $Update -or
            (Get-ItemProperty -Path $UninstallKey -ErrorAction SilentlyContinue).InstallLocation -eq $InstallDir)
        if ($declared) { Register-Uninstaller $UninstallKey $InstallDir $expected.Version }
        Write-Message "ZkPlayer $($expected.Version) est install&eacute;. Pour l'ouvrir : le raccourci ZkPlayer, sur le Bureau ou dans le menu D&eacute;marrer." 'Green'

        if (-not $Quiet -and -not $Update) {
            if (-not (Test-Vlc)) { Install-Vlc }
            Start-ZkPlayer $InstallDir $Port '--window'
        }
    }
    catch {
        $failed = $true
        Write-Message ([Net.WebUtility]::HtmlEncode($_.Exception.Message)) 'Red'
    }
    finally {
        # Before the cleaning, which can wait for an antivirus. After a failure, this is the previous version.
        if ($Update -and $stopped) {
            try { Start-ZkPlayer $InstallDir $Port '--window --no-open' }
            catch { $failed = $true; Write-Message ([Net.WebUtility]::HtmlEncode($_.Exception.Message)) 'Red' }
        }
        try {
            foreach ($file in $downloaded) { [IO.File]::Delete($file) }
            # Not recursive: it may hold something else.
            if ($downloaded) { [IO.Directory]::Delete((Split-Path -Parent $Archive)) }
        }
        catch { }
        foreach ($folder in $temporary) {
            if (-not [IO.Directory]::Exists($folder)) { continue }
            try { Invoke-WithRetry { [IO.Directory]::Delete($folder, $true) } }
            catch { Write-Message "Ce dossier temporaire peut &ecirc;tre supprim&eacute; : $folder" 'Yellow' }
        }
    }
    # From memory, `exit` would close the window of the user, and the message with it.
    if ($failed -and $PSCommandPath) { exit 1 }
}
