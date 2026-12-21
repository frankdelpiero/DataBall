# Actualización semanal de datos (la lanza el Programador de tareas cada lunes).
# Descarga CSV de football-data.co.uk, completa con ESPN la última jornada, consulta
# API-Football (si hay clave en .env), regenera public/data y rellena los resultados de
# predicciones/. Deja un registro en data/logs/.

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root 'data\logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("update-{0}.log" -f (Get-Date -Format 'yyyy-MM-dd'))

"=== Actualización $(Get-Date -Format 's') ===" | Out-File $log -Encoding utf8
& npm.cmd run ingest *>&1 | Out-File $log -Append -Encoding utf8
$code = $LASTEXITCODE
# Rellena los resultados de los pronósticos guardados en predicciones/
& npm.cmd run resultados *>&1 | Out-File $log -Append -Encoding utf8
"=== Fin (código $code) $(Get-Date -Format 's') ===" | Out-File $log -Append -Encoding utf8

# Conserva solo los 12 registros más recientes
Get-ChildItem $logDir -Filter 'update-*.log' | Sort-Object Name -Descending |
  Select-Object -Skip 12 | Remove-Item -Force

exit $code
