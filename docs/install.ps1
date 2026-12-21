# Auto-instalador y actualizador de "repos" para Windows (sin permisos de administrador).
# Instala en %LOCALAPPDATA%\repos\bin y actualiza la variable PATH a nivel de USUARIO.
# Apunta siempre a la ultima release en https://github.com/DevToolsCli/repos/releases/latest
#
# Uso en PowerShell:
#   irm https://devtoolscli.github.io/repos/install.ps1 | iex
#
# Uso con curl.exe:
#   curl.exe -fsSL https://devtoolscli.github.io/repos/install.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command -
#
# Opciones por variables de entorno (al usar "| iex"):
#   $env:REPOS_FORCE="1"       # Reinstalar aunque ya este en la ultima version
#   $env:REPOS_SHELL_HOOK="1"  # Agregar Invoke-Expression (repos shell-init powershell) a $PROFILE
#   $env:REPOS_UNINSTALL="1"   # Desinstalar repos y limpiar PATH de usuario

param(
    [switch]$Force,
    [switch]$ShellHook,
    [switch]$NoVsCode,
    [switch]$Uninstall,
    [string]$InstallDir = ""
)

$ErrorActionPreference = "Stop"

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$RepoSlug = "DevToolsCli/repos"
$AssetName = "repos.exe"

if (-not $Force -and ($env:REPOS_FORCE -eq "1" -or $env:REPOS_FORCE -eq "true")) { $Force = $true }
if (-not $ShellHook -and ($env:REPOS_SHELL_HOOK -eq "1" -or $env:REPOS_SHELL_HOOK -eq "true")) { $ShellHook = $true }
if (-not $NoVsCode -and ($env:REPOS_NO_VSCODE -eq "1" -or $env:REPOS_NO_VSCODE -eq "true")) { $NoVsCode = $true }
if (-not $Uninstall -and ($env:REPOS_UNINSTALL -eq "1" -or $env:REPOS_UNINSTALL -eq "true")) { $Uninstall = $true }

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    if (-not [string]::IsNullOrWhiteSpace($env:REPOS_INSTALL_DIR)) {
        $InstallDir = $env:REPOS_INSTALL_DIR
    } else {
        $localBase = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME "AppData\Local" }
        $InstallDir = Join-Path $localBase "repos\bin"
    }
}

$BinDest = Join-Path $InstallDir $AssetName

function Normalize-Version([string]$Raw) {
    if ([string]::IsNullOrWhiteSpace($Raw)) { return "" }
    $clean = $Raw.Trim()
    if ($clean.StartsWith("v") -or $clean.StartsWith("V")) { $clean = $clean.Substring(1) }
    return ($clean -split "\s+")[0]
}

function Add-UserPath([string]$Dir) {
    $normTarget = $Dir.TrimEnd('\')
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $entries = @()
    if (-not [string]::IsNullOrWhiteSpace($userPath)) {
        $entries = $userPath -split ';' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    }
    $alreadyInUser = $false
    foreach ($e in $entries) {
        if ($e.Trim().TrimEnd('\').Equals($normTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
            $alreadyInUser = $true
            break
        }
    }
    if (-not $alreadyInUser) {
        $nextPath = if ($entries.Count -gt 0) { ($entries + $normTarget) -join ';' } else { $normTarget }
        [Environment]::SetEnvironmentVariable("Path", $nextPath, "User")
        Write-Host "[OK] Variable de entorno de usuario PATH actualizada (sin permisos de administrador): $normTarget" -ForegroundColor Green
    }

    # Actualizar PATH de la sesion actual para uso inmediato
    $sessionEntries = ($env:Path -split ';') | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    $inSession = $false
    foreach ($e in $sessionEntries) {
        if ($e.Trim().TrimEnd('\').Equals($normTarget, [System.StringComparison]::OrdinalIgnoreCase)) {
            $inSession = $true
            break
        }
    }
    if (-not $inSession) {
        $env:Path = "$normTarget;$env:Path"
    }
}

function Remove-UserPath([string]$Dir) {
    $normTarget = $Dir.TrimEnd('\')
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if ([string]::IsNullOrWhiteSpace($userPath)) { return }
    $entries = $userPath -split ';' | Where-Object {
        -not [string]::IsNullOrWhiteSpace($_) -and
        -not $_.Trim().TrimEnd('\').Equals($normTarget, [System.StringComparison]::OrdinalIgnoreCase)
    }
    [Environment]::SetEnvironmentVariable("Path", ($entries -join ';'), "User")
}

function Ensure-PowerShellHook {
    if (-not $ShellHook) { return }
    $profilePath = $PROFILE
    $profileDir = Split-Path -Parent $profilePath
    if (-not (Test-Path $profileDir)) { New-Item -ItemType Directory -Force -Path $profileDir | Out-Null }
    if (-not (Test-Path $profilePath)) { New-Item -ItemType File -Force -Path $profilePath | Out-Null }
    $content = Get-Content $profilePath -Raw -ErrorAction SilentlyContinue
    if ($null -eq $content -or -not $content.Contains("repos shell-init")) {
        Add-Content -Path $profilePath -Value "`n# repos CLI (cd nativo en focus/into/unfocus)`nInvoke-Expression (repos shell-init powershell)"
        Write-Host "[OK] Hook de PowerShell agregado en $profilePath" -ForegroundColor Green
    }
}

if ($Uninstall) {
    if (Test-Path $BinDest) {
        Remove-Item -Force $BinDest
        Write-Host "[OK] repos desinstalado de $BinDest" -ForegroundColor Green
    } else {
        Write-Host "[i] repos no estaba instalado en $BinDest" -ForegroundColor Yellow
    }
    Remove-UserPath $InstallDir
    Write-Host "[OK] Ruta removida del PATH de usuario." -ForegroundColor Green
    return
}

# Resolver ultima release sin depender exclusivamente del rate limit de la API
Write-Host "-> Consultando la ultima release de $RepoSlug..." -ForegroundColor Cyan
$LatestTag = ""
try {
    $req = [System.Net.HttpWebRequest]::Create("https://github.com/$RepoSlug/releases/latest")
    $req.AllowAutoRedirect = $true
    $req.UserAgent = "repos-installer"
    $resp = $req.GetResponse()
    $finalUri = $resp.ResponseUri.AbsoluteUri
    $resp.Close()
    if ($finalUri -match "/releases/tag/([^/?#]+)") {
        $LatestTag = $Matches[1]
    }
} catch {
    try {
        $api = Invoke-RestMethod -Uri "https://api.github.com/repos/$RepoSlug/releases/latest" -Headers @{ "User-Agent" = "repos-installer" }
        if ($api.tag_name) { $LatestTag = [string]$api.tag_name }
    } catch {
        $LatestTag = ""
    }
}

$LatestVer = Normalize-Version $LatestTag
$DownloadUrl = if ($LatestTag) {
    "https://github.com/$RepoSlug/releases/download/$LatestTag/$AssetName"
} else {
    "https://github.com/$RepoSlug/releases/latest/download/$AssetName"
}

# Detectar instalacion existente (instalar vs actualizar)
$Mode = "install"
$InstalledVer = ""
if (Test-Path $BinDest) {
    $Mode = "update"
    try {
        $rawVer = (& $BinDest --version 2>$null | Out-String)
        $InstalledVer = Normalize-Version $rawVer
    } catch {
        $InstalledVer = ""
    }
}

if ($Mode -eq "update" -and -not $Force -and $InstalledVer -and $LatestVer -and ($InstalledVer -eq $LatestVer)) {
    Write-Host "[OK] repos v$InstalledVer ya esta instalado y actualizado en $BinDest." -ForegroundColor Green
    Add-UserPath $InstallDir
    Ensure-PowerShellHook
    return
}

if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
}

$TmpFile = Join-Path $InstallDir ".repos.tmp.$([guid]::NewGuid().ToString('N')).exe"

try {
    if ($Mode -eq "update") {
        $verInfo = if ($InstalledVer) { "v$InstalledVer -> $($LatestTag)" } else { "-> $LatestTag" }
        Write-Host "-> Actualizando repos ($verInfo)..." -ForegroundColor Cyan
    } else {
        $label = if ($LatestTag) { $LatestTag } else { "latest" }
        Write-Host "-> Instalando repos $label en $BinDest..." -ForegroundColor Cyan
    }

    if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
        & curl.exe -fL --progress-bar $DownloadUrl -o $TmpFile
        if ($LASTEXITCODE -ne 0) { throw "curl.exe fallo al descargar $DownloadUrl" }
    } else {
        Invoke-WebRequest -Uri $DownloadUrl -OutFile $TmpFile -UseBasicParsing
    }

    if (-not (Test-Path $TmpFile) -or (Get-Item $TmpFile).Length -lt 1024) {
        throw "El archivo descargado esta vacio o incompleto."
    }

    # Verificar cabecera PE ("MZ") del ejecutable de Windows
    $header = [System.IO.File]::ReadAllBytes($TmpFile)[0..1]
    if ($header[0] -ne 0x4D -or $header[1] -ne 0x5A) {
        throw "El archivo descargado no parece un ejecutable valido de Windows (.exe)."
    }

    # Reemplazo seguro (en Windows renombrar el viejo evita bloqueos si estaba en cache)
    $BackupFile = "$BinDest.old"
    if (Test-Path $BackupFile) { Remove-Item -Force $BackupFile -ErrorAction SilentlyContinue }
    if (Test-Path $BinDest) {
        Move-Item -Force $BinDest $BackupFile
    }
    Move-Item -Force $TmpFile $BinDest
    if (Test-Path $BackupFile) { Remove-Item -Force $BackupFile -ErrorAction SilentlyContinue }
} finally {
    if (Test-Path $TmpFile) { Remove-Item -Force $TmpFile -ErrorAction SilentlyContinue }
}

$FinalVer = $LatestVer
try {
    $vOut = (& $BinDest --version 2>$null | Out-String)
    $normOut = Normalize-Version $vOut
    if ($normOut) { $FinalVer = $normOut }
} catch {}

if ($Mode -eq "update") {
    $arrow = if ($InstalledVer) { " (v$InstalledVer -> v$FinalVer)" } else { " (v$FinalVer)" }
    Write-Host "[OK] repos actualizado correctamente$arrow en $BinDest" -ForegroundColor Green
} else {
    Write-Host "[OK] repos v$FinalVer instalado correctamente en $BinDest" -ForegroundColor Green
}

function Install-VsCodeExtension {
    if ($NoVsCode) { return }
    $editors = @("code", "cursor", "windsurf", "antigravity", "codium") | Where-Object { Get-Command $_ -ErrorAction SilentlyContinue }
    if (-not $editors -or $editors.Count -eq 0) { return }
    $vsixUrl = if ($LatestTag) {
        "https://github.com/$RepoSlug/releases/download/$LatestTag/repos-vscode.vsix"
    } else {
        "https://github.com/$RepoSlug/releases/latest/download/repos-vscode.vsix"
    }
    $tmpVsix = Join-Path ([System.IO.Path]::GetTempPath()) "repos-vscode-$([guid]::NewGuid().ToString('N')).vsix"
    try {
        Invoke-WebRequest -Uri $vsixUrl -OutFile $tmpVsix -UseBasicParsing -ErrorAction Stop
        if ((Test-Path $tmpVsix) -and (Get-Item $tmpVsix).Length -gt 256) {
            $hdr = [System.IO.File]::ReadAllBytes($tmpVsix)[0..1]
            if ($hdr[0] -eq 0x50 -and $hdr[1] -eq 0x4B) {
                foreach ($ed in $editors) {
                    & $ed --install-extension $tmpVsix --force 2>$null | Out-Null
                    if ($LASTEXITCODE -eq 0) {
                        Write-Host "[OK] Extension VS Code de repos instalada/actualizada en $ed" -ForegroundColor Green
                    }
                }
            }
        }
    } catch {
        # Best-effort: never fail CLI installation if VSIX is unavailable
    } finally {
        if (Test-Path $tmpVsix) { Remove-Item -Force $tmpVsix -ErrorAction SilentlyContinue }
    }
}

Add-UserPath $InstallDir
Ensure-PowerShellHook
Install-VsCodeExtension
Write-Host "-> Listo. Prueba ejecutando: repos --version" -ForegroundColor Gray
