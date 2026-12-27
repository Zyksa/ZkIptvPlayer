# Short address of packaging/windows/install.ps1, which installs or updates ZkPlayer:
#   irm https://github.com/Zyksa/ZkIptvPlayer/raw/main/install.ps1 | iex
Invoke-RestMethod https://raw.githubusercontent.com/Zyksa/ZkIptvPlayer/main/packaging/windows/install.ps1 | Invoke-Expression
