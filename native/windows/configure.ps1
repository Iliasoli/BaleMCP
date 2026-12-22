$ErrorActionPreference = 'Stop'
$conf = Join-Path $env:USERPROFILE '.balemcp-native'
New-Item -ItemType Directory -Force -Path $conf | Out-Null
$runtime = (Read-Host 'Official Windows tunnel runtime full path').Trim('"')
if (-not (Test-Path -LiteralPath $runtime -PathType Leaf)) { throw 'Runtime not found' }
$id = Read-Host 'Tunnel ID (tunnel_...)'
if ($id -notmatch '^tunnel_[a-zA-Z0-9_-]+$') { throw 'Invalid tunnel ID' }
$key = Read-Host 'Restricted runtime API key' -AsSecureString
if ($key.Length -eq 0) { throw 'Empty key' }
@{runtime=$runtime; id=$id; key=($key | ConvertFrom-SecureString)} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $conf 'tunnel.json') -Encoding UTF8
Remove-Variable key
Write-Host 'Saved tunnel key using Windows user-bound DPAPI.'
