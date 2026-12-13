param([string]$Message = 'Unify storefront layout and harden payment and supplier procurement')

$ErrorActionPreference = 'Stop'
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $repoRoot

function Invoke-Checked([scriptblock]$Command) {
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Command failed (exit $LASTEXITCODE). No later publishing step was executed." }
}

$remote = & git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notin @('https://github.com/Hint727/Domestic-Forest.git','git@github.com:Hint727/Domestic-Forest.git')) {
    throw 'Unexpected Git remote. Expected Hint727/Domestic-Forest.'
}
$branch = & git branch --show-current
if ($LASTEXITCODE -ne 0 -or $branch -ne 'main') { throw 'Switch to the intended main branch before publishing.' }

Invoke-Checked { node deploy/cloudflare/check-domestic-target.mjs }
Invoke-Checked { python deploy/cloudflare/verify-domestic-db.py }
Invoke-Checked { python deploy/cloudflare/audit-domestic-schema.py }
Invoke-Checked { git diff --check }
Invoke-Checked { node --experimental-transform-types apps/worker/tests/security-regression.mjs }
Invoke-Checked { node --experimental-transform-types apps/worker/tests/purchase-safety-regression.mjs }

$paths = @(
    '.gitignore',
    'DEPLOY_CLOUDFLARE.md',
    'DEPLOY_FREE.md',
    'deploy/cloudflare/README.md',
    '.github/workflows/cicd.yml',
    'apps/worker/wrangler.jsonc',
    'apps/worker/package.json',
    'apps/web/wrangler.jsonc',
    'deploy/cloudflare/domestic-migrations',
    'deploy/cloudflare/check-domestic-target.mjs',
    'deploy/cloudflare/verify-domestic-db.py',
    'deploy/cloudflare/audit-domestic-schema.py',
    '.github/workflows/deploy-cloudflare-api.yml',
    '.github/workflows/deploy-cloudflare-web.yml',
    'apps/web/app',
    'apps/web/components/layout',
    'apps/web/components/shared/turnstile-gate.tsx',
    'apps/web/components/shared/turnstile-challenges.ts',
    'apps/web/components/shared/turnstile.tsx',
    'apps/web/components/store/product-card.tsx',
    'apps/web/components/store/quick-buy-modal.tsx',
    'apps/web/components/store/rmb-reference.tsx',
    'apps/web/lib/reference-rate.ts',
    'apps/web/components/admin/purchase-safety.tsx',
    'apps/web/components/admin/ellaix-catalog.tsx',
    'apps/web/next.config.mjs',
    'apps/web/worker.mjs',
    'apps/web/services/api.ts',
    'apps/web/types/index.ts',
    'apps/worker/.dev.vars.example',
    'apps/worker/src',
    'apps/worker/tests',
    'deploy/cloudflare/migrations/0019_checkout_security.sql',
    'deploy/cloudflare/migrations/0020_purchase_safety.sql',
    'deploy/cloudflare/migrations/0021_ellaix_purchases.sql',
    'deploy/cloudflare/ELLAIXSHOP.md',
    'deploy/cloudflare/security-preflight.sql',
    'deploy/cloudflare/SECURITY-0019.md',
    'deploy/cloudflare/SECURITY-0020.md',
    'deploy/cloudflare/publish.ps1',
    'deploy/cloudflare/prepare-procurement.mjs'
)
Invoke-Checked { git add -- @paths }
if (& git ls-files -- apps/web/components/admin-action-confirm.tsx) {
    Invoke-Checked { git add -u -- apps/web/components/admin-action-confirm.tsx }
}
$staged = @(& git -c core.quotepath=false diff --cached --name-only)
if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect staged files.' }
foreach ($file in $staged) {
    $permitted = $file -eq 'apps/web/components/admin-action-confirm.tsx'
    foreach ($path in $paths) {
        if ($file -eq $path -or $file.StartsWith($path + '/',[System.StringComparison]::Ordinal)) { $permitted = $true; break }
    }
    if (!$permitted) { throw "An unrelated file is already staged: $file. Review your index before committing." }
    if ($file -match '(?i)(forest-db-before-|Forest-.+\.md$|(^|/)\.env($|\.)|(^|/)\.dev\.vars$|next-env\.d\.ts$)') {
        throw "A local/private/generated file is staged: $file"
    }
}
if ($staged.Count -gt 0) { Invoke-Checked { git commit -m $Message } }
Invoke-Checked { git push origin main }
Write-Host 'Code uploaded to Hint727/Domestic-Forest main.' -ForegroundColor Green
Write-Host 'Deploy API first (its workflow applies pending D1 migrations), then deploy Web:'
Write-Host 'https://github.com/Hint727/Domestic-Forest/actions/workflows/deploy-cloudflare-api.yml'
Write-Host 'https://github.com/Hint727/Domestic-Forest/actions/workflows/deploy-cloudflare-web.yml'
