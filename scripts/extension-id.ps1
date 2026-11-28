# ID de extensão sem compactação: SHA-256 do caminho da pasta em UTF-16 (letra da unidade maiúscula),
# 32 primeiros dígitos hex trocados por a-p. É assim que o Chrome calcula. Usado por host\install.ps1 e desktop\install.ps1.
function Get-UnpackedExtensionId([string]$Path) {
  $full = (Resolve-Path -LiteralPath $Path).Path.TrimEnd('\')
  $full = $full.Substring(0, 1).ToUpper() + $full.Substring(1)
  $hash = [System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::Unicode.GetBytes($full))
  return -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}
