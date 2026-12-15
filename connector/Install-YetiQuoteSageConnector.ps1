param(
    [string]$ApiBaseUrl = "https://yeti-quote.yeti-lab.fr",
    [string]$SageDataFile = "",
    [securestring]$Token
)

$ErrorActionPreference = "Stop"
$installDirectory = "$env:ProgramData\YetiQuote\SageConnector"
$scriptSource = Join-Path $PSScriptRoot "YetiQuote.SageConnector.ps1"
$scriptDestination = Join-Path $installDirectory "YetiQuote.SageConnector.ps1"
$configPath = Join-Path $installDirectory "config.json"
$taskName = "Synchronisation des clients Sage"
$taskPath = "\YetiQuote\"

function Test-SageMobileSource {
    param([string]$Source)
    return ($Source.Length -gt 5 -and $Source.StartsWith("!Srv!", [StringComparison]::OrdinalIgnoreCase))
}

function Test-SageDataSource {
    param([string]$Source)
    if ([string]::IsNullOrWhiteSpace($Source)) { return $false }
    if ($Source.StartsWith("!Srv!", [StringComparison]::OrdinalIgnoreCase)) {
        return (Test-SageMobileSource $Source)
    }
    return (Test-Path -LiteralPath $Source)
}

function Resolve-SageDataSource {
    param([string]$ExplicitSource, [string]$ProgramData, [string]$ExistingSource)

    if (-not [string]::IsNullOrWhiteSpace($ExplicitSource)) {
        $source = $ExplicitSource.Trim()
        if (-not (Test-SageDataSource $source)) { throw "Source Sage explicite invalide ou introuvable." }
        return $source
    }

    # Keep the accented path correct in Windows PowerShell 5.1, even without a UTF-8 BOM.
    $sageRoot = Join-Path $ProgramData "Ciel\Applications\Ciel Gestion Commerciale"
    $aliasDirectory = Join-Path $sageRoot "Compl$([char]0x00E9)ments utilisateur\Alias"
    $candidates = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    if (Test-Path -LiteralPath $aliasDirectory) {
        $encoding = [Text.Encoding]::GetEncoding(1252)
        foreach ($alias in (Get-ChildItem -LiteralPath $aliasDirectory -Filter "*.SgWgcAlias" -File)) {
            $source = $encoding.GetString([IO.File]::ReadAllBytes($alias.FullName)).Trim()
            if (Test-SageMobileSource $source) { [void]$candidates.Add($source) }
        }
    }

    # Preserve the historical local default and valid non-standard installed configurations.
    $localSource = Join-Path $sageRoot "YETI FACTORY\CDMDATA"
    if (Test-Path -LiteralPath $localSource) { [void]$candidates.Add($localSource) }
    $source = $ExistingSource.Trim()
    if (Test-SageDataSource $source) { [void]$candidates.Add($source) }

    if ($candidates.Count -eq 0) {
        throw "Aucune source Sage valide. Indiquez -SageDataFile explicitement."
    }
    if ($candidates.Count -gt 1) {
        throw "Plusieurs sources Sage possibles. Indiquez -SageDataFile explicitement."
    }
    foreach ($source in $candidates) { return $source }
}

if (-not (Test-Path -LiteralPath $scriptSource)) {
    throw "Script du connecteur introuvable : $scriptSource"
}
$configExists = Test-Path -LiteralPath $configPath
$config = [ordered]@{}
if ($configExists) {
    try {
        $existing = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($existing -isnot [pscustomobject]) { throw "Invalid configuration object" }
        foreach ($property in $existing.PSObject.Properties) {
            $config[$property.Name] = $property.Value
        }
    }
    catch { throw "Configuration existante illisible. Restaurez le fichier avant de réinstaller." }
}

$SageDataFile = Resolve-SageDataSource -ExplicitSource $SageDataFile `
    -ProgramData $env:ProgramData -ExistingSource ([string]$config.sageDataFile)
$configChanged = -not $configExists
if (([string]$config.sageDataFile).Trim() -cne $SageDataFile) {
    $config.sageDataFile = $SageDataFile
    $configChanged = $true
}
if ($PSBoundParameters.ContainsKey('ApiBaseUrl') -or [string]::IsNullOrWhiteSpace($config.apiBaseUrl)) {
    if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) { throw "L'adresse de YetiQuote est vide." }
    $config.apiBaseUrl = $ApiBaseUrl.TrimEnd("/")
    $configChanged = $true
}
if ([string]::IsNullOrWhiteSpace($config.sourceName)) {
    $config.sourceName = "$env:COMPUTERNAME / $env:USERNAME"
    $configChanged = $true
}
if ($null -ne $Token -or [string]::IsNullOrWhiteSpace($config.encryptedToken)) {
    if ($null -eq $Token) {
        $Token = Read-Host "Jeton du connecteur configuré dans Coolify" -AsSecureString
    }
    if ($Token.Length -lt 32) { throw "Le jeton doit contenir au moins 32 caractères." }
    $config.encryptedToken = ConvertFrom-SecureString $Token
    $configChanged = $true
}
else {
    try {
        $storedToken = ConvertTo-SecureString ([string]$config.encryptedToken)
        $storedToken.Dispose()
    }
    catch {
        throw "Le jeton enregistré est illisible. Utilisez le même compte Windows ou fournissez un jeton de remplacement."
    }
}

New-Item -ItemType Directory -Path $installDirectory -Force | Out-Null
Copy-Item -LiteralPath $scriptSource -Destination $scriptDestination -Force

if ($configChanged) {
    $temporaryConfig = Join-Path $installDirectory ([IO.Path]::GetRandomFileName())
    try {
        $config | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $temporaryConfig -Encoding UTF8
        if ($configExists) {
            [IO.File]::Replace($temporaryConfig, $configPath, [NullString]::Value)
        }
        else {
            [IO.File]::Move($temporaryConfig, $configPath)
        }
    }
    finally {
        if (Test-Path -LiteralPath $temporaryConfig) { Remove-Item -LiteralPath $temporaryConfig }
    }
}

$powerShell32 = "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"
$arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$scriptDestination`" -ConfigPath `"$configPath`""
$action = New-ScheduledTaskAction -Execute $powerShell32 -Argument $arguments
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Days 3650) -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Action $action -Trigger $trigger `
    -Settings $settings -Description "Lecture des fiches clients Sage 50 et synchronisation vers YetiQuote." `
    -Force | Out-Null
Start-ScheduledTask -TaskName $taskName -TaskPath $taskPath

Write-Host "Connecteur installé et prêt. Sage ne sera lu qu'après une demande dans YetiQuote."
if (Test-SageMobileSource $SageDataFile) {
    Write-Host "Source Sage : Donnees Mobiles."
} else {
    Write-Host "Source Sage : dossier local."
}
Write-Host "Journal : $installDirectory\connector.log"
