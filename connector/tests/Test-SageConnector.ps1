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

# Parse both production files and load the source selection functions for isolated tests.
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
    $local = Join-Path $root 'YETI FACTORY\CDMDATA'
    $customLocal = Join-Path $temp 'other-local'
    $mobile = "!Srv!Test-$([char]0x00E9)"
    $other = '!Srv!Other'
    $encoding = [Text.Encoding]::GetEncoding(1252)
    New-Item -ItemType Directory -Path $aliasDir -Force | Out-Null

    Assert-Throws { Resolve-SageDataSource '' $temp '' } '*Aucune source*' 'No source fails safely'
    Assert-Throws { Resolve-SageDataSource '!Srv!' $temp '' } '*invalide*' 'Empty remote alias rejected'
    Assert-Throws { Resolve-SageDataSource $customLocal $temp '' } '*invalide*' 'Missing explicit local rejected'
    Assert-Equal (Resolve-SageDataSource $mobile $temp '') $mobile 'Explicit remote accepted without Test-Path'

    New-Item -ItemType Directory -Path $local -Force | Out-Null
    Assert-Equal (Resolve-SageDataSource '' $temp '') $local 'Historical local fallback'
    $localFile = Join-Path $temp 'local-CDMDATA'
    New-Item -ItemType File -Path $localFile | Out-Null
    Assert-Equal (Resolve-SageDataSource $localFile $temp '') $localFile 'Explicit local file accepted'
    $a1 = Join-Path $aliasDir 'one.SgWgcAlias'
    $a2 = Join-Path $aliasDir 'two.SgWgcAlias'
    [IO.File]::WriteAllBytes($a1, $encoding.GetBytes("  $mobile`r`n"))
    Assert-Throws { Resolve-SageDataSource '' $temp '' } '*Plusieurs sources*' 'Local plus remote is ambiguous'
    Assert-Equal (Resolve-SageDataSource $local $temp '') $local 'Explicit local takes precedence'
    Assert-Equal (Resolve-SageDataSource $mobile $temp '') $mobile 'Explicit remote takes precedence'
    Remove-Item -LiteralPath $local
    Assert-Equal (Resolve-SageDataSource '' $temp '') $mobile 'CP1252 mobile alias detected and trimmed'
    [IO.File]::WriteAllBytes($a2, $encoding.GetBytes($mobile))
    Assert-Equal (Resolve-SageDataSource '' $temp '') $mobile 'Duplicate aliases collapse'
    [IO.File]::WriteAllBytes($a2, $encoding.GetBytes($other))
    Assert-Throws { Resolve-SageDataSource '' $temp '' } '*Plusieurs sources*' 'Distinct mobile aliases fail safely'
    Remove-Item -LiteralPath $a1, $a2

    New-Item -ItemType Directory -Path $customLocal | Out-Null
    Assert-Equal (Resolve-SageDataSource '' $temp $customLocal) $customLocal 'Existing non-standard local source preserved'
    Assert-Equal (Resolve-SageDataSource '' $temp $mobile) $mobile 'Existing mobile source preserved'
    [IO.File]::WriteAllBytes($a1, $encoding.GetBytes($other))
    Assert-Throws { Resolve-SageDataSource '' $temp $mobile } '*Plusieurs sources*' 'Changed mobile alias requires explicit choice'
    Assert-Equal (Resolve-SageDataSource $other $temp $mobile) $other 'Explicit source overrides old config'

    # Run the installer only against fixtures, with every scheduled-task operation mocked.
    & {
        function New-ScheduledTaskAction { param($Execute, $Argument) @{} }
        function New-ScheduledTaskTrigger { param([switch]$AtLogOn, $User) @{} }
        function New-ScheduledTaskSettingsSet {
            param($MultipleInstances, [switch]$StartWhenAvailable, $ExecutionTimeLimit, $RestartCount, $RestartInterval)
            @{}
        }
        function Register-ScheduledTask { param($TaskName, $TaskPath, $Action, $Trigger, $Settings, $Description, [switch]$Force) }
        function Start-ScheduledTask { param($TaskName, $TaskPath) }
        function Read-Host { throw 'Unexpected credential prompt' }
        function ConvertTo-SecureString {
            param($Value)
            if ($Value -ne 'fixture-protected-token') { throw 'Invalid fixture token' }
            [Security.SecureString]::new()
        }
        function ConvertFrom-SecureString { param($Value) 'fixture-new-protected-token' }

        $previousProgramData = $env:ProgramData
        try {
            $env:ProgramData = $temp
            Remove-Item -LiteralPath $a1
            $installDir = Join-Path $temp 'YetiQuote\SageConnector'
            $configPath = Join-Path $installDir 'config.json'
            $token = [Security.SecureString]::new()
            foreach ($character in ('x' * 40).ToCharArray()) { $token.AppendChar($character) }
            & $installerPath -SageDataFile $mobile -Token $token
            $fresh = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
            Assert-Equal $fresh.encryptedToken 'fixture-new-protected-token' 'Fresh install saves protected token'
            Assert-Equal $fresh.sageDataFile $mobile 'Fresh install saves explicit source'

            [ordered]@{
                apiBaseUrl = 'https://previous.example.invalid'
                sageDataFile = $mobile
                sourceName = 'fixture-source-label'
                encryptedToken = 'fixture-protected-token'
                extension = @{ group = @{ setting = 'keep this' } }
            } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $configPath -Encoding UTF8
            $before = (Get-FileHash -LiteralPath $configPath).Hash
            & $installerPath
            Assert-Equal (Get-FileHash -LiteralPath $configPath).Hash $before 'Reinstall leaves configuration byte-for-byte unchanged'

            [IO.File]::WriteAllBytes($a1, $encoding.GetBytes($other))
            Assert-Throws { & $installerPath } '*Plusieurs sources*' 'Ambiguous reinstall is refused'
            Assert-Equal (Get-FileHash -LiteralPath $configPath).Hash $before 'Ambiguous reinstall leaves configuration intact'
            & $installerPath -ApiBaseUrl 'https://replacement.example.invalid/' -SageDataFile $other -Token $token
            $updated = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
            Assert-Equal $updated.apiBaseUrl 'https://replacement.example.invalid' 'Explicit URL replaces installed URL'
            Assert-Equal $updated.sageDataFile $other 'Explicit source replaces installed source'
            Assert-Equal $updated.encryptedToken 'fixture-new-protected-token' 'Explicit token replaces stored token'
            Assert-Equal $updated.sourceName 'fixture-source-label' 'Updates preserve source label'
            Assert-Equal $updated.extension.group.setting 'keep this' 'Updates preserve other nested settings'
            $updatedHash = (Get-FileHash -LiteralPath $configPath).Hash
            Assert-Throws { & $installerPath -SageDataFile $other } '*jeton*' 'Unreadable protected token fails safely'
            Assert-Equal (Get-FileHash -LiteralPath $configPath).Hash $updatedHash 'Unreadable token leaves configuration intact'
        }
        finally { $env:ProgramData = $previousProgramData }
    }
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
Assert-Equal ($worker -match '\.Exception\.Message') $false 'Raw exception text is not used in worker error output'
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
