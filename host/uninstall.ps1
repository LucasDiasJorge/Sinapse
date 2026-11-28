<#
.SYNOPSIS
  Remove o registro do host local da Sinapse do usuário atual. Os dados do workspace e os arquivos desta pasta ficam.
#>
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.lucasjorge.estudoteca'
if (Test-Path -LiteralPath $key) {
  Remove-Item -LiteralPath $key -Force
  Write-Host 'Host da Sinapse removido do registro.'
} else {
  Write-Host 'O host da Sinapse não estava registrado.'
}
