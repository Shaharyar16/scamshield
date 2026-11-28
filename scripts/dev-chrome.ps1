# Starts the dev Chrome used by the Chrome DevTools MCP.
# Persistent profile on D: so the Gemini Nano download and chrome://flags survive restarts.
# Launched by us (not by the MCP) so Chrome keeps normal component/model downloads enabled.
param(
  [string]$ProfileDir = "D:\dev\chrome-mcp-profile",
  [int]$Port = 9222
)

try {
  $null = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 2
  Write-Output "Dev Chrome already running on port $Port"
  exit 0
} catch {}

$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (-not (Test-Path $chrome)) { $chrome = "${env:LOCALAPPDATA}\Google\Chrome\Application\chrome.exe" }
New-Item -ItemType Directory -Force $ProfileDir | Out-Null

Start-Process -FilePath $chrome -ArgumentList @(
  "--user-data-dir=$ProfileDir",
  "--remote-debugging-port=$Port",
  "--enable-unsafe-extension-debugging",
  "--no-first-run",
  "--no-default-browser-check",
  "about:blank"
)

for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $v = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/version" -TimeoutSec 2
    Write-Output "Dev Chrome up: $($v.Browser) on port $Port, profile $ProfileDir"
    exit 0
  } catch {}
}
Write-Error "Dev Chrome did not start on port $Port"
exit 1
