# Actualización semanal de datos (la lanza el Programador de tareas cada lunes).
# Descarga CSV de football-data.co.uk, consulta API-Football (si hay clave en .env)
# y regenera public/data. Deja un registro en data/logs/.

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root 'data\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("update-{0}.log" -f (Get-Date -Format 'yyyy-MM-dd'))

"=== Actualización $(Get-Date -Format 's') ===" | Out-File $log -Encoding utf8
& npm.cmd run ingest *>&1 | Out-File $log -Append -Encoding utf8
$code = $LASTEXITCODE
"=== Fin (código $code) $(Get-Date -Format 's') ===" | Out-File $log -Append -Encoding utf8

# Conserva solo los 12 registros más recientes
Get-ChildItem $logDir -Filter 'update-*.log' | Sort-Object Name -Descending |
  Select-Object -Skip 12 | Remove-Item -Force

exit $code
