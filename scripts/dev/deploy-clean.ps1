# Builds the web app from a clean worktree of origin/main and deploys Hosting.
# Other agents' uncommitted files never ship. Env files are copied from the main checkout (gitignored).
param([string]$Only = "hosting")
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$wt = "D:\dev\scamshield-deploy"
Push-Location $repo
git fetch -q origin
if (-not (Test-Path $wt)) { git worktree add --detach $wt origin/main | Out-Null }
Pop-Location
Push-Location $wt
git reset -q --hard
git clean -qfd -e apps/web/.env.local -e apps/web/.env.production.local -e node_modules
git checkout -q --detach origin/main
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "checkout failed" }
Write-Output ("Deploying " + (git log --oneline -1))
foreach ($f in "apps\web\.env.local", "apps\web\.env.production.local") { Copy-Item (Join-Path $repo $f) (Join-Path $wt $f) -Force }
pnpm install --frozen-lockfile | Select-Object -Last 1
pnpm --filter @scamshield/web build | Select-String "built in"
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "build failed" }
node scripts/check-no-secrets.mjs
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "secret check failed" }
firebase deploy --only $Only --project scamshield-drgth | Select-String "complete|Error|URL"
Pop-Location
