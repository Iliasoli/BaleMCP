$ErrorActionPreference = 'Stop'
$conf = Join-Path $env:USERPROFILE '.balemcp-native'
if (-not (Test-Path -LiteralPath (Join-Path $conf 'state.json'))) { throw 'Enroll first' }
$c = Get-Content -LiteralPath (Join-Path $conf 'tunnel.json') -Raw | ConvertFrom-Json
$secret = ConvertTo-SecureString $c.key
$env:CONTROL_PLANE_API_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
$env:CONTROL_PLANE_TUNNEL_ID = $c.id
$node = (Get-Command node.exe).Source.Replace('\','/')
$server = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..')).Path 'server.mjs').Replace('\','/')
$env:MCP_COMMAND = ('"{0}" "{1}"' -f $node,$server)
$env:HEALTH_LISTEN_ADDR = '127.0.0.1:18080'
try {
  while ($true) {
    & $c.runtime run
    Write-Host "Runtime stopped ($LASTEXITCODE). Restarting in 15 seconds. Ctrl+C to stop."
    Start-Sleep 15
  }
} finally {
  Remove-Item Env:CONTROL_PLANE_API_KEY, Env:CONTROL_PLANE_TUNNEL_ID, Env:MCP_COMMAND -ErrorAction SilentlyContinue
}
