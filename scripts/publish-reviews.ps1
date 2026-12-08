param([Parameter(Mandatory)][string]$ModelRoot)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with $LASTEXITCODE" }
}
# This checkout is reserved for generated publication snapshots.
Invoke-Checked git @('pull','--ff-only','origin','main')
Invoke-Checked node @('scripts/sync-review.mjs',$ModelRoot)
Invoke-Checked git @('add','--','recordings.json','publisher-titles.json','corpus')
& git diff --cached --quiet
if ($LASTEXITCODE -eq 1) {
    Invoke-Checked node @('scripts/build.mjs')
    Invoke-Checked git @('commit','-m','Sync verified transcript review states')
} elseif ($LASTEXITCODE -ne 0) { throw 'Cannot inspect staged snapshot' }
Invoke-Checked git @('push','origin','HEAD:main')
