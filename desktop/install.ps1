<#
.SYNOPSIS
  Instala a Sinapse como app do Windows: atalho na Área de Trabalho e no Menu Iniciar que abre a tela principal
  numa janela própria do Chrome, sem abas nem barra de endereço.
.DESCRIPTION
  O atalho chama o Chrome com --app=chrome-extension://<ID>/app/app.html, no perfil em que a extensão está carregada.
  O script calcula o ID da extensão a partir da pasta <esta ferramenta>\extension, acha o perfil do Chrome que a tem,
  gera o ícone (.ico) a partir dos PNGs da extensão e grava os atalhos só para o usuário atual (sem admin).
  Os atalhos levam a identidade que o Chrome dá à janela do app na barra de tarefas (AppUserModelID): assim a barra
  de tarefas mostra o ícone e o nome do atalho na janela aberta, e "Fixar" fixa o atalho. O .ico leva no nome um
  pedaço do hash do desenho: um ícone novo vira um arquivo novo, e o Windows não mostra o antigo guardado no cache.
  A barra de estudo das versões antigas saiu: o script tira o atalho, o "Abrir com o Windows" e a configuração dela.
  Pode rodar de novo quando quiser (os atalhos são substituídos). Se mover a pasta da extensão, rode de novo.
  Para remover: .\uninstall.ps1.
.PARAMETER ExtensionId
  ID mostrado em chrome://extensions, se a extensão foi carregada de outra pasta que não <esta ferramenta>\extension.
.PARAMETER ChromeProfile
  Pasta do perfil do Chrome (ex.: Default, "Profile 1"). Padrão: o perfil em que a extensão está instalada.
.PARAMETER NoBar
  Aceito e ignorado (a barra de estudo saiu), para quem ainda chama com ele.
#>
[CmdletBinding()]
param(
  [string]$ExtensionId,
  [string]$ChromeProfile,
  [switch]$NoBar
)

$ErrorActionPreference = 'Stop'
$toolDir = Split-Path $PSScriptRoot -Parent
$extensionDir = Join-Path $toolDir 'extension'
$appName = 'Sinapse'

function Find-Chrome {
  foreach ($key in 'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    $path = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).'(default)'
    if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
  }
  $candidates = @((Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'), (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'))
  if (${env:ProgramFiles(x86)}) { $candidates += Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe' }
  return $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}

# Perfis do Chrome que conhecem a extensão (ela aparece nas preferências do perfil em que foi carregada).
function Find-Profiles([string]$Id) {
  $userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
  if (-not (Test-Path -LiteralPath $userData)) { return @() }
  return @(Get-ChildItem -LiteralPath $userData -Directory | Where-Object {
      $dir = $_.FullName
      @('Secure Preferences', 'Preferences') | Where-Object { Select-String -LiteralPath (Join-Path $dir $_) -SimpleMatch "`"$Id`"" -Quiet -ErrorAction SilentlyContinue }
    } | ForEach-Object { $_.Name })
}

# .ico com os PNGs da extensão dentro (formato aceito desde o Windows Vista): cabeçalho, um registro por tamanho e os PNGs.
function New-Icon([string[]]$Pngs) {
  $images = @($Pngs | ForEach-Object { , [System.IO.File]::ReadAllBytes($_) })
  $stream = New-Object System.IO.MemoryStream
  $writer = New-Object System.IO.BinaryWriter $stream
  $writer.Write([System.UInt16]0)
  $writer.Write([System.UInt16]1)
  $writer.Write([System.UInt16]$images.Count)
  $offset = 6 + 16 * $images.Count
  foreach ($png in $images) {
    # Largura e altura vêm do cabeçalho IHDR do PNG (big-endian, bytes 16 a 23); 256 ou mais vira 0 no .ico.
    $width = ([int]$png[16] -shl 24) -bor ([int]$png[17] -shl 16) -bor ([int]$png[18] -shl 8) -bor [int]$png[19]
    $height = ([int]$png[20] -shl 24) -bor ([int]$png[21] -shl 16) -bor ([int]$png[22] -shl 8) -bor [int]$png[23]
    $writer.Write([byte]($width % 256))
    $writer.Write([byte]($height % 256))
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([System.UInt16]1)
    $writer.Write([System.UInt16]32)
    $writer.Write([System.UInt32]$png.Length)
    $writer.Write([System.UInt32]$offset)
    $offset += $png.Length
  }
  foreach ($png in $images) { $writer.Write($png) }
  $writer.Flush()
  return , $stream.ToArray()
}

# A identidade (AppUserModelID) que o Chrome dá à janela --app deste endereço, montada como no Chrome
# (ShellUtil::BuildAppUserModelId): "Chrome", o nome do app (host + "_" + caminho do endereço) e, fora do perfil
# Default, o do perfil; cada parte com no máximo 31 caracteres (o meio sai), espaços viram "_".
function Get-ChromeAppId([string]$Url, [string]$ProfileDirectory) {
  $uri = [Uri]$Url
  $components = @('Chrome', "$($uri.Host)_$($uri.AbsolutePath)")
  if ($ProfileDirectory -and $ProfileDirectory -ne 'Default') { $components += ("User Data.$ProfileDirectory" -replace '[^A-Za-z0-9.]', '') }
  $max = [Math]::Floor((64 - ($components.Count - 1)) / $components.Count)
  $parts = foreach ($component in $components) {
    if ($component.Length -gt $max) { $component.Substring(0, [Math]::Floor($max / 2)) + $component.Substring($component.Length - [Math]::Floor(($max + 1) / 2)) } else { $component }
  }
  return ($parts -join '.') -replace ' ', '_'
}

# Grava e lê o AppUserModelID de um atalho (.lnk), pelo IPropertyStore do Shell; e avisa o Explorer de que os ícones
# mudaram.
if (-not ('SinapseShortcut' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
public static class SinapseShortcut {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out uint count);
    [PreserveSig] int GetAt(uint index, out PropertyKey key);
    [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
    [PreserveSig] int SetValue(ref PropertyKey key, ref PropVariant value);
    [PreserveSig] int Commit();
  }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey { public Guid Format; public uint Id; }
  [StructLayout(LayoutKind.Sequential)] struct PropVariant { public ushort Type; public ushort R1, R2, R3; public IntPtr Value; public IntPtr Extra; }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant value);
  [DllImport("shell32.dll")] static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);
  static PropertyKey appIdKey = new PropertyKey { Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = 5 };

  public static void SetAppId(string path, string appId) {
    object link = new ShellLink();
    try {
      ((IPersistFile)link).Load(path, 2);
      var value = new PropVariant { Type = 31, Value = Marshal.StringToCoTaskMemUni(appId) };
      try {
        Marshal.ThrowExceptionForHR(((IPropertyStore)link).SetValue(ref appIdKey, ref value));
        Marshal.ThrowExceptionForHR(((IPropertyStore)link).Commit());
      } finally {
        Marshal.FreeCoTaskMem(value.Value);
      }
      ((IPersistFile)link).Save(path, true);
    } finally {
      Marshal.ReleaseComObject(link);
    }
  }

  public static string GetAppId(string path) {
    object link = new ShellLink();
    try {
      ((IPersistFile)link).Load(path, 0);
      PropVariant value;
      Marshal.ThrowExceptionForHR(((IPropertyStore)link).GetValue(ref appIdKey, out value));
      try { return value.Type == 31 ? Marshal.PtrToStringUni(value.Value) : null; } finally { PropVariantClear(ref value); }
    } finally {
      Marshal.ReleaseComObject(link);
    }
  }

  public static void RefreshIcons() { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
}
'@
}

$chrome = Find-Chrome
if (-not $chrome) { throw 'Não achei o Google Chrome instalado.' }

if (-not $ExtensionId) {
  . (Join-Path $toolDir 'scripts\extension-id.ps1')
  $ExtensionId = Get-UnpackedExtensionId $extensionDir
}
$ExtensionId = $ExtensionId.Trim()
if ($ExtensionId -notmatch '^[a-p]{32}$') { throw "ID de extensão inválido: $ExtensionId (são 32 letras de a a p; copie de chrome://extensions)." }

if (-not $ChromeProfile) {
  $profiles = Find-Profiles $ExtensionId
  if (-not $profiles.Count) {
    throw "Nenhum perfil do Chrome tem a extensão $ExtensionId. Carregue a pasta $extensionDir em chrome://extensions (modo do desenvolvedor) ou informe -ExtensionId e -ChromeProfile."
  }
  $ChromeProfile = if ($profiles -contains 'Default') { 'Default' } else { $profiles[0] }
  if ($profiles.Count -gt 1) { Write-Warning "A extensão está em mais de um perfil ($($profiles -join ', ')): usando $ChromeProfile. Para outro, rode com -ChromeProfile." }
}

$iconBytes = New-Icon (@(16, 32, 48, 128, 256) | ForEach-Object { Join-Path $extensionDir "icons\icon$_.png" } | Where-Object { Test-Path -LiteralPath $_ })
$iconHash = -join ([System.Security.Cryptography.SHA256]::Create().ComputeHash($iconBytes)[0..3] | ForEach-Object { $_.ToString('x2') })
$icon = Join-Path $PSScriptRoot "$appName-$iconHash.ico"
[System.IO.File]::WriteAllBytes($icon, $iconBytes)

$url = "chrome-extension://$ExtensionId/app/app.html"
$appId = Get-ChromeAppId $url $ChromeProfile
$shell = New-Object -ComObject WScript.Shell
# O app se chamava Estudoteca: os atalhos e o ícone com o nome antigo saem, para não ficarem dois. Ícones de antes
# (outro desenho, ou o Sinapse.ico sem hash) também.
foreach ($old in (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Estudoteca.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Estudoteca.lnk')) {
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old }
}
Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ico' | Where-Object { $_.FullName -ne $icon -and $_.Name -match '^(Sinapse|Estudoteca)' } | Remove-Item
$created = @()
foreach ($folder in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
  $path = Join-Path $folder "$appName.lnk"
  $link = $shell.CreateShortcut($path)
  $link.TargetPath = $chrome
  $link.Arguments = "--profile-directory=`"$ChromeProfile`" --app=$url"
  $link.WorkingDirectory = Split-Path $chrome -Parent
  $link.IconLocation = "$icon,0"
  $link.Description = 'Sinapse: biblioteca de estudos de computação'
  $link.Save()
  [SinapseShortcut]::SetAppId($path, $appId)
  $created += $path
}

# Atalhos fixados na barra de tarefas que abrem o app (fixados antes, com o ícone antigo): ganham o ícone e a identidade.
$pinned = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'
$updated = @()
if (Test-Path -LiteralPath $pinned) {
  foreach ($file in Get-ChildItem -LiteralPath $pinned -Filter '*.lnk') {
    $link = $shell.CreateShortcut($file.FullName)
    if ($link.Arguments -notlike "*--app=$url*") { continue }
    $link.IconLocation = "$icon,0"
    $link.Save()
    [SinapseShortcut]::SetAppId($file.FullName, $appId)
    $updated += $file.FullName
  }
}

# Confere o que ficou gravado em cada atalho.
foreach ($path in $created + $updated) {
  $link = $shell.CreateShortcut($path)
  if ($link.TargetPath -ne $chrome -or $link.Arguments -notlike "*--app=$url*" -or [SinapseShortcut]::GetAppId($path) -ne $appId) { throw "O atalho $path não ficou como esperado." }
}

# A barra de estudo das versões antigas saiu: tira o atalho, o "Abrir com o Windows" e a configuração dela.
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (Get-ItemProperty -LiteralPath $run -Name 'EstudotecaBarra' -ErrorAction SilentlyContinue) { Remove-ItemProperty -LiteralPath $run -Name 'EstudotecaBarra' }
foreach ($old in @((Join-Path ([Environment]::GetFolderPath('Programs')) 'Barra de estudo.lnk'), (Join-Path $PSScriptRoot 'EstudotecaBarra.json'), (Join-Path $env:LOCALAPPDATA 'Estudoteca\barra.json'))) {
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old }
}

# O Explorer relê os ícones (os dos atalhos e o cache de ícones do Windows).
[SinapseShortcut]::RefreshIcons()
$ie4uinit = Join-Path $env:SystemRoot 'System32\ie4uinit.exe'
if (Test-Path -LiteralPath $ie4uinit) { Start-Process -FilePath $ie4uinit -ArgumentList '-show' -WindowStyle Hidden -Wait }

Write-Host "App instalado para o usuário $([Environment]::UserName)."
Write-Host "  Atalhos:   $($created -join "`n             ")"
if ($updated) { Write-Host "  Fixados:   $($updated -join "`n             ")" }
Write-Host "  Abre:      $url"
Write-Host "  Perfil:    $ChromeProfile"
Write-Host "  Ícone:     $icon"
Write-Host "  Janela:    $appId (identidade na barra de tarefas)"
Write-Host "  Chrome:    $chrome"
Write-Host ''
Write-Host 'Abra pela Área de Trabalho ou pelo Menu Iniciar. Para fixar na barra de tarefas: com o app aberto, clique com o botão direito no ícone dele na barra e escolha Fixar.' -ForegroundColor Green
