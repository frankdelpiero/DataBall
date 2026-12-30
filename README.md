# DataBall

Web para estimar probabilidades de fútbol a partir de datos históricos:

- **1X2** (victoria local, empate, victoria visitante).
- **Goles**: más y menos de 1,5 a 4,5.
- **Córners** y **amarillas**: más y menos de cada línea.

Cada cifra separa el rendimiento **como local en casa** y **como visitante fuera**, al estilo de AdamChoi. Además incluye fichas de estilo de juego por equipo y un **modo europeo** para cruces entre equipos de ligas distintas (Champions League, Europa League y Conference League).

Además, la sección **Datos** explora las estadísticas de la temporada: equipos, jugadores y partidos, por secciones (ofensiva, creación y pase, defensiva, porteros y miscelánea).

Es una herramienta de análisis, no de apuestas: las probabilidades son estimaciones y no garantizan ningún resultado.

## Requisitos

- [Node.js](https://nodejs.org/) 20 o superior.
- Windows (solo para la tarea local de actualización; la web y el flujo de GitHub funcionan en cualquier sistema).

## Instalación

```powershell
git clone <URL-DEL-REPOSITORIO>
cd Analista_Partidos
npm install
npm run dev
```

Abre http://localhost:5173 en el navegador.

## Uso

1. Elige una liga o competición en la franja superior.
2. Pulsa un partido próximo o elige local, visitante, fecha y árbitro (si la liga tiene datos de árbitros) y pulsa **Analizar**.
3. En las competiciones europeas, elige los equipos entre los participantes o en cualquier liga.

La dirección guarda lo que se ve, así que se puede compartir un partido y usar atrás y adelante. Parámetros: `modo=datos`, `liga`, `local`, `visitante`, `fecha`, `arbitro`, `ver` (pestaña) y, en cruces europeos, `liga-local` y `liga-visitante`.

Las pestañas **Goles**, **Córners** y **Tarjetas** empiezan con la **línea destacada**: «más de» en la línea más alta con al menos un 70 % de probabilidad, o «menos de» en la más baja con al menos un 70 % (gana el lado más probable; si ninguno llega, «sin línea destacada»). Es el mismo criterio que la skill de informes. Cada línea muestra la probabilidad de «más de» y de «menos de», y el resumen enseña el lado más probable de cada línea.

## Análisis de datos

Se abre con el conmutador de la cabecera y tiene tres pestañas:

- **Explorar:** gráfico con los dos ejes a elegir, clasificación por métrica y tabla completa, por equipos o por jugadores.
- **Comparar equipos:** cara a cara por secciones, perfil en radar, cruce de ataque contra defensa, jugadores destacados y forma reciente.
- **Partidos:** ficha de cada encuentro jugado y victorias logradas con menos xG que el rival.

La misma comparación aparece en la pestaña **Análisis** de cada partido, también en los cruces europeos si las dos ligas tienen datos.

| Cobertura | Ligas |
|---|---|
| Completa | LaLiga, Premier League, Serie A, Bundesliga, Ligue 1, Eredivisie, Liga Portugal, Championship (Inglaterra) |
| Parcial (sin intercepciones, duelos, centros ni otras métricas avanzadas) | LaLiga 2, Pro League (Bélgica), Premiership (Escocia), Süper Lig, Serie B, 2. Bundesliga, Ligue 2, League One y League Two (Inglaterra), Super League (Grecia) |
| Sin análisis | El resto: falta xG por partido o estadísticas de jugadores en las fuentes |

El desplegable de ligas indica la cobertura de cada una.

## Actualizar datos

```powershell
npm run ingest       # CSV de football-data.co.uk + ESPN (última jornada) + API-Football (si hay clave) + public/data + fiabilidad + análisis de datos
```

- football-data.co.uk tarda unos días en publicar cada jornada. `npm run ingest:espn` rellena con ESPN los partidos terminados que aún faltan (como mucho los 21 últimos días) en las 18 ligas con código de ESPN; cuando el CSV los publica, manda el CSV. Comprobado en 2026-27 (LaLiga, Premier, Serie A y Bundesliga, 532 partidos): marcador idéntico en el 100 %, córners en el 96,6 % (todos a ±1) y amarillas en el 90,2 %.
- `npm run ingest:espn` guarda además los partidos de los próximos 14 días de esas 18 ligas: son los que salen en «Próximos partidos».
- Los CSV traen también las cuotas medias de cierre (1X2 y más/menos de 2,5): se guardan en `odds` de cada partido solo como referencia del backtest; el modelo no las usa.
- Sin clave solo se usan los CSV de football-data.co.uk: unas 38 ligas con resultados y 22 con córners y tarjetas. Fuera de las 18 ligas con ESPN, los próximos partidos cubren solo 2 o 3 días.
- Con una clave gratuita de API-Football, copia `.env.example` a `.env` y rellena `API_FOOTBALL_KEY`. Así se añaden los próximos 7 días y las ligas sin CSV, respetando el límite de 100 peticiones al día con caché. El archivo `.env` nunca se sube al repositorio.
- El análisis de datos (`npm run ingest:analysis`) tarda unos 15-20 minutos porque consulta la ficha de cada jugador. Omite las ligas generadas hace menos de 20 horas; `-- --force esp-1` fuerza una. Si una liga falla, conserva sus datos anteriores.
- Para limitar las ligas de una ejecución, usa `API_FOOTBALL_LEAGUES=esp-1,eng-1`.

### Actualización automática (lunes)

- **Tarea:** "Analista de Partidos - actualizar datos", en el Programador de tareas de Windows.
- **Cuándo:** cada lunes a las 8:00. Si el equipo está apagado, se ejecuta al encenderlo.
- **Qué hace:** lanza `scripts/weekly-update.ps1`, que ejecuta `npm run ingest`, rellena los resultados de `predicciones/`, publica los datos en la web (`npm run publicar -- --datos`) y guarda un registro en `data/logs/`.
- **Si algo falla:** la web se queda como estaba y el motivo aparece al final del registro.

Para lanzarla a mano:

```powershell
Start-ScheduledTask -TaskName "Analista de Partidos - actualizar datos"
```

## Publicar en Netlify

```powershell
npm run publicar
```

Pasa los tests, compila, publica en https://databall-fc.netlify.app y comprueba que la web muestra lo nuevo. Necesita una sesión de Netlify en el equipo: `npx netlify-cli login`, una sola vez.

**Los cambios de código solo salen a la web con este comando.** La actualización de los lunes publica los datos nuevos con el código de la última publicación (copia en `data/publicado/`), así que un cambio a medias no se publica solo. En los dos casos se detiene si los datos están rotos o faltan ligas respecto a la web.

### Alternativa: publicar desde GitHub

`.github/workflows/actualizar-datos.yml` también regenera los datos cada lunes y los sube al repositorio, sin depender de que el equipo esté encendido. Ese flujo no llega a la web mientras Netlify no esté enlazado al repositorio. Para enlazarlo:

1. **Antes, sube el código actual a la rama principal:** al enlazar, Netlify publica lo que haya en GitHub y sustituye la web.
2. En Netlify: **Project configuration → Build & deploy → Link repository → GitHub**. La configuración ya está en `netlify.toml`.
3. En GitHub: **Settings → Actions → General → Workflow permissions → Read and write permissions**.
4. Si usas claves, añádelas en **Settings → Secrets and variables → Actions**: secretos `API_FOOTBALL_KEY` y `FOOTYSTATS_API_KEY`, y variable `FOOTYSTATS_LEAGUES`.
5. Quita la publicación de `scripts/weekly-update.ps1` para que no haya dos vías a la vez.

## FootyStats (opcional, de pago)

1. Contrata un plan en https://footystats.org/api/ y copia la clave en `.env` (`FOOTYSTATS_API_KEY`).
2. `npm run ingest:footystats -- --list` muestra tus ligas y sus `season_id`.
3. Rellena `FOOTYSTATS_LEAGUES=esp-1:ID,eng-1:ID` y ejecuta `npm run ingest`.

El conector no se ha probado con la API real; si el formato no coincide, se detiene sin escribir datos. Antes de publicar, revisa las condiciones: según sus preguntas frecuentes no se permite redistribuir los datos en bruto, y los ficheros de `public/data` son accesibles para cualquier visitante.

## Estructura

- `scripts/`: ingesta (`ingest-csv.ts`, `ingest-espn.ts`, `ingest-api.ts`, `ingest-analysis.ts`), fusión (`build-dataset.ts`), catálogo de ligas (`leagues.ts`), alias de equipos, validación (`backtest.ts`, `umbrales.ts`, `fiabilidad.ts`), pronóstico para la skill (`pronostico.ts`) y registro de pronósticos (`actualizar-resultados.ts`, `evaluar-pronosticos.ts`).
- `src/model/`: modelo Dixon-Coles con fuerzas separadas en casa y fuera, ponderación por recencia y encogimiento. Para ataque y defensa cuenta a partes iguales los goles y los que cabría esperar de los tiros a puerta. Cada línea destacada se compara con la frecuencia de esa línea en la liga. Córners y tarjetas usan binomial negativa, con factor árbitro y agresividad de estilo. `crossLeague.ts` resuelve los cruces entre ligas.
- `src/analysis/`: catálogo de métricas del análisis de datos y sus secciones.
- `src/ui/`: interfaz en DOM nativo (tema claro y oscuro, responsive), camisetas y colores de equipo (`teamColors.ts`), nombres visibles (`teamNames.ts`: los datos conservan el de la fuente) y dirección (`route.ts`). `analysis/` se descarga solo al abrirla.
- `src/styles/`: `tokens.css` reúne colores, tipografía (cinco tamaños) y medidas; `app.css` y `analysis.css` solo usan esos tokens. El único color fuerte es el de los equipos; el amarillo queda para tarjetas y avisos.
- `src/assets/fonts/`: Archivo (licencia OFL), servida desde la propia web.
- `public/data/`: datos generados, fichas de estilo, colores de equipaciones y participantes UEFA.

## Validación

```powershell
npm test
npm run backtest -- esp-1 eng-1 --season=all
npm run umbrales
npm run fiabilidad
```

- `backtest`: Brier y log-loss del modelo frente a la frecuencia de la liga y frente a las cuotas de cierre.
- `umbrales`: acierto, cobertura y ventaja sobre la frecuencia de la liga de las recomendaciones Over / Under con cada umbral. Con el 70 % la ventaja es máxima o casi en goles, córners y tarjetas; por eso es el umbral de `src/model/recommend.ts`.
- `fiabilidad`: genera `public/data/fiabilidad.json`, el nivel (alta, media, baja) de cada mercado en cada liga según cuánto mejora el modelo a la frecuencia de la liga en las dos últimas temporadas. Se ejecuta dentro de `npm run ingest`.

### Pronóstico de un partido (lo usa la skill)

```powershell
npm run pronostico -- "Bayern Munich" "Werder Bremen" --liga ger-1 --fecha 2026-12-18 --arbitro "Felix Zwayer"
```

Devuelve en JSON las probabilidades del mismo modelo que la web, el mercado recomendado de goles, córners y tarjetas, las medias de la temporada y la fiabilidad histórica. La skill `analista-partidos` lo llama desde `dossier.py` (ruta del proyecto en la variable `DATABALL_PROJECT`); si no lo encuentra, usa un modelo de respaldo y lo avisa.

### Pronósticos guardados

`predicciones/*.json` guarda cada pronóstico (un registro por partido) y su resultado. La skill lo añade con `dossier.py --guardar`; `npm run resultados` rellena marcador, córners y amarillas desde `public/data` (lo hace la actualización semanal) y `npm run evaluar` calcula los aciertos, el sesgo y el error por mercado. Con `resultado: null` el partido queda pendiente; `tarjetas_fiable: false` lo excluye de tarjetas.

```powershell
npm run resultados
npm run evaluar
npm run evaluar -- 2026-12
```

## Fuentes

Los datos históricos vienen de [football-data.co.uk](https://www.football-data.co.uk/) y, con clave, de [API-Football](https://www.api-football.com/). ESPN completa la última jornada mientras no está en el CSV. El análisis de datos añade estadísticas de ESPN y, para la Premier, xG individual de Fantasy Premier League. Las fichas de estilo se basan en prensa deportiva y fuentes públicas. Las equipaciones son orientativas.
