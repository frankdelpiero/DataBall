/**
 * Descarga CSV de football-data.co.uk:
 *  - main: mmz4281/{SSSS}/{CODE}.csv  (temporada actual y anterior) → data/raw/csv/{SSSS}/{CODE}.csv
 *  - fixtures.csv (próximos partidos main)                          → data/raw/csv/fixtures.csv
 *  - extra: new/{CODE}.csv (todas las temporadas, solo resultados)    → data/raw/csv/extra/{CODE}.csv
 *  - new_league_fixtures.csv (próximos partidos extra)              → data/raw/csv/new_league_fixtures.csv
 *
 * Uso: npm run ingest:csv
 */
import { writeFileSync } from 'node:fs';
import { LEAGUES, csvSeasonCode, splitSeasonStart } from './leagues';
import { USER_AGENT, ensureDir, looksLikeCsv, p, sleep } from './lib/util';

const BASE = 'https://www.football-data.co.uk';
const PAUSE_MS = 300;

type Result = 'ok' | 'missing' | 'error';

async function download(url: string, dest: string): Promise<Result> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
    if (res.status === 404) return 'missing';
    if (!res.ok) {
      console.warn(`  ! HTTP ${res.status} ${url}`);
      return 'error';
    }
    const text = await res.text();
    if (!looksLikeCsv(text)) return 'missing'; // el servidor a veces devuelve HTML en lugar de 404
    ensureDir(dest.replace(/[\\/][^\\/]+$/, ''));
    writeFileSync(dest, text);
    return 'ok';
  } catch (e) {
    console.warn(`  ! ${url}: ${(e as Error).message}`);
    return 'error';
  }
}

async function main() {
  const current = splitSeasonStart();
  const seasons = [csvSeasonCode(current), csvSeasonCode(current - 1)];
  const counts: Record<Result, number> = { ok: 0, missing: 0, error: 0 };
  const log = (r: Result, label: string) => {
    counts[r]++;
    console.log(`  ${r === 'ok' ? '✓' : r === 'missing' ? '–' : '✗'} ${label}${r === 'missing' ? ' (no publicado)' : ''}`);
  };

  console.log(`football-data.co.uk · temporadas ${seasons.join(', ')}`);
  for (const lg of LEAGUES.filter((l) => l.csvCode)) {
    for (const s of seasons) {
      const r = await download(`${BASE}/mmz4281/${s}/${lg.csvCode}.csv`, p('data', 'raw', 'csv', s, `${lg.csvCode}.csv`));
      log(r, `${lg.id} ${s}/${lg.csvCode}`);
      await sleep(PAUSE_MS);
    }
  }

  log(await download(`${BASE}/fixtures.csv`, p('data', 'raw', 'csv', 'fixtures.csv')), 'fixtures.csv');
  await sleep(PAUSE_MS);

  for (const lg of LEAGUES.filter((l) => l.csvExtraCode)) {
    const r = await download(`${BASE}/new/${lg.csvExtraCode}.csv`, p('data', 'raw', 'csv', 'extra', `${lg.csvExtraCode}.csv`));
    log(r, `${lg.id} extra/${lg.csvExtraCode}`);
    await sleep(PAUSE_MS);
  }
  log(
    await download(`${BASE}/new_league_fixtures.csv`, p('data', 'raw', 'csv', 'new_league_fixtures.csv')),
    'new_league_fixtures.csv',
  );

  console.log(`\nDescargados: ${counts.ok} · no publicados: ${counts.missing} · errores: ${counts.error}`);
  if (counts.ok === 0) process.exitCode = 1;
}

main();
