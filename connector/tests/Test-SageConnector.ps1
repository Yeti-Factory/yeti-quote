$ErrorActionPreference = 'Stop'
$connectorRoot = Split-Path -Parent $PSScriptRoot
$installerPath = Join-Path $connectorRoot 'Install-YetiQuoteSageConnector.ps1'
$workerPath = Join-Path $connectorRoot 'YetiQuote.SageConnector.ps1'

function Assert-Equal {
    param($Actual, $Expected, [string]$Case)
    if ($Actual -cne $Expected) { throw "FAIL: $Case" }
    Write-Host "PASS: $Case"
}

function Assert-Throws {
    param([scriptblock]$Action, [string]$Pattern, [string]$Case)
    $caught = $false
    try { $null = & $Action }
    catch {
        if ($_.Exception.Message -notlike $Pattern) { throw }
        $caught = $true
    }
    Assert-Equal $caught $true $Case
}

# Parse both production files; import only the pure installer functions, never run installation.
$tokens = $null
$errors = $null
$installerAst = [System.Management.Automation.Language.Parser]::ParseFile($installerPath, [ref]$tokens, [ref]$errors)
Assert-Equal (@($errors).Count) 0 'Installer parses'
$workerAst = [System.Management.Automation.Language.Parser]::ParseFile($workerPath, [ref]$tokens, [ref]$errors)
Assert-Equal (@($errors).Count) 0 'Worker parses'
$names = @('Test-SageMobileSource', 'Test-SageDataSource', 'Resolve-SageDataSource')
$functions = @($installerAst.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $names -contains $node.Name
}, $false))
Assert-Equal $functions.Count 3 'Source selection functions available'
foreach ($fn in $functions) { . ([scriptblock]::Create($fn.Extent.Text)) }

$temp = Join-Path ([IO.Path]::GetTempPath()) ("YetiQuote-Sage-Test-" + [guid]::NewGuid().ToString())
try {
    $root = Join-Path $temp 'Ciel\Applications\Ciel Gestion Commerciale'
    $aliasDir = Join-Path $root "Compl$([char]0x00E9)ments utilisateur\Alias"
    $config = Join-Path $temp 'config.json'
    $local = Join-Path $root 'YETI FACTORY\CDMDATA'
    $customLocal = Join-Path $temp 'other-local'
    $mobile = "!Srv!Test-$([char]0x00E9)"
    $other = '!Srv!Other'
    $encoding = [Text.Encoding]::GetEncoding(1252)
    New-Item -ItemType Directory -Path $aliasDir -Force | Out-Null

    Assert-Throws { Resolve-SageDataSource '' $temp $config } '*Aucune source*' 'No source fails safely'
    Assert-Throws { Resolve-SageDataSource '!Srv!' $temp $config } '*invalide*' 'Empty remote alias rejected'
    Assert-Throws { Resolve-SageDataSource $customLocal $temp $config } '*invalide*' 'Missing explicit local rejected'
    Assert-Equal (Resolve-SageDataSource $mobile $temp $config) $mobile 'Explicit remote accepted without Test-Path'

    New-Item -ItemType Directory -Path $local -Force | Out-Null
    Assert-Equal (Resolve-SageDataSource '' $temp $config) $local 'Historical local fallback'
    $localFile = Join-Path $temp 'local-CDMDATA'
    New-Item -ItemType File -Path $localFile | Out-Null
    Assert-Equal (Resolve-SageDataSource $localFile $temp $config) $localFile 'Explicit local file accepted'
    $a1 = Join-Path $aliasDir 'one.SgWgcAlias'
    $a2 = Join-Path $aliasDir 'two.SgWgcAlias'
    [IO.File]::WriteAllBytes($a1, $encoding.GetBytes("  $mobile`r`n"))
    Assert-Throws { Resolve-SageDataSource '' $temp $config } '*Plusieurs sources*' 'Local plus remote is ambiguous'
    Assert-Equal (Resolve-SageDataSource $local $temp $config) $local 'Explicit local takes precedence'
    Assert-Equal (Resolve-SageDataSource $mobile $temp $config) $mobile 'Explicit remote takes precedence'
    Remove-Item -LiteralPath $local
    Assert-Equal (Resolve-SageDataSource '' $temp $config) $mobile 'CP1252 mobile alias detected and trimmed'
    [IO.File]::WriteAllBytes($a2, $encoding.GetBytes($mobile))
    Assert-Equal (Resolve-SageDataSource '' $temp $config) $mobile 'Duplicate aliases collapse'
    [IO.File]::WriteAllBytes($a2, $encoding.GetBytes($other))
    Assert-Throws { Resolve-SageDataSource '' $temp $config } '*Plusieurs sources*' 'Distinct mobile aliases fail safely'
    Remove-Item -LiteralPath $a1, $a2

    New-Item -ItemType Directory -Path $customLocal | Out-Null
    @{ sageDataFile = $customLocal } | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding UTF8
    Assert-Equal (Resolve-SageDataSource '' $temp $config) $customLocal 'Existing non-standard local source preserved'
    @{ sageDataFile = $mobile } | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding UTF8
    Assert-Equal (Resolve-SageDataSource '' $temp $config) $mobile 'Existing mobile source preserved'
    [IO.File]::WriteAllBytes($a1, $encoding.GetBytes($other))
    Assert-Throws { Resolve-SageDataSource '' $temp $config } '*Plusieurs sources*' 'Changed mobile alias requires explicit choice'
    Assert-Equal (Resolve-SageDataSource $other $temp $config) $other 'Explicit source overrides old config'
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}

# Static contract: no COM creation before the empty-queue guard; document engine only.
$worker = $workerAst.Extent.Text
$guard = $worker.IndexOf('if ($null -eq $request)')
$com = $worker.IndexOf('New-Object -ComObject CielGestionCommerciale.Application')
Assert-Equal ($guard -ge 0 -and $com -gt $guard -and $worker.IndexOf('continue', $guard) -gt $guard -and $worker.IndexOf('continue', $guard) -lt $com) $true 'No COM on empty queue (static)'
Assert-Equal ($worker -match '\$document\.CreateEngine\(97004\)') $true 'Engine attached to opened document'
Assert-Equal ($worker -match '\$application\.CreateEngine\(') $false 'No application-level fallback'
$engineCalls = @($workerAst.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.InvokeMemberExpressionAst] -and
    $node.Expression -is [System.Management.Automation.Language.VariableExpressionAst] -and
    $node.Expression.VariablePath.UserPath -eq 'engine'
}, $true))
Assert-Equal ($engineCalls.Count -gt 0) $true 'Client engine calls found'
foreach ($call in $engineCalls) {
    Assert-Equal (@('Exist', 'Load', 'GetFieldValStr') -contains $call.Member.Value) $true ('Read-only engine call: ' + $call.Member.Value)
}
Write-Host 'All offline Sage connector checks passed. Live COM testing is still required.'
