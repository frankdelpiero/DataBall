/**
 * Publica la web en Netlify con la sesión de la CLI (npx netlify-cli login).
 *
 *   npm run publicar             pasa los tests, compila y publica código y datos
 *   npm run publicar -- --datos  publica solo los datos, con el código de la última publicación
 *
 * La actualización semanal usa --datos: así no sale a la web un cambio de código a medias. Antes de
 * publicar compara con la web y se detiene si los datos nuevos están incompletos.
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import type { AnalysisInfo, LeagueInfo } from '../src/types';

const SITE = 'https://databall-fc.netlify.app';
/** Copia de lo último publicado (no se sube al repositorio). */
const LAST = 'data/publicado';
const CLI = 'npx --yes netlify-cli@27.33.0';

const run = (cmd: string) => execSync(cmd, { stdio: 'inherit' });
const read = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Lee un fichero de la web; reintenta si la red falla un momento. */
async function live(path: string, tries = 4): Promise<string> {
  try {
    const res = await fetch(`${SITE}/${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`responde ${res.status}`);
    return await res.text();
  } catch (err) {
    if (tries <= 1) throw new Error(`No se pudo leer ${SITE}/${path}: ${err instanceof Error ? err.message : err}.`);
    await wait(3000);
    return live(path, tries - 1);
  }
}

/** Error si los datos locales están rotos o tienen bastante menos que la web. */
async function checkData(): Promise<void> {
  for (const dir of ['public/data/leagues', 'public/data/analysis']) for (const f of readdirSync(dir)) read(`${dir}/${f}`);
  const count = (list: LeagueInfo[]) => ({ leagues: list.filter((l) => l.matchCount > 0).length, matches: list.reduce((n, l) => n + l.matchCount, 0) });
  const [now, before] = [count(read('public/data/leagues.json')), count(JSON.parse(await live('data/leagues.json')))];
  const [an, anBefore] = [read<AnalysisInfo[]>('public/data/analysis/index.json').length, (JSON.parse(await live('data/analysis/index.json')) as AnalysisInfo[]).length];
  console.log(`Ligas: ${before.leagues} → ${now.leagues}. Partidos: ${before.matches} → ${now.matches}. Con análisis: ${anBefore} → ${an}.`);
  // Al empezar una temporada se descarta la más antigua: los partidos pueden bajar algo
  if (now.leagues < before.leagues || an < anBefore || now.matches < before.matches * 0.6) throw new Error('Faltan datos respecto a la web: no se publica.');
}

async function main(): Promise<void> {
  const onlyData = process.argv.includes('--datos');
  if (onlyData && !existsSync(`${LAST}/index.html`)) throw new Error('No hay copia de la última publicación. Ejecuta antes «npm run publicar».');
  await checkData();
  if (!onlyData) {
    run('npm test');
    run('npm run build');
    rmSync(LAST, { recursive: true, force: true });
    cpSync('dist', LAST, { recursive: true });
  } else {
    rmSync(`${LAST}/data`, { recursive: true, force: true });
    cpSync('public/data', `${LAST}/data`, { recursive: true });
  }
  run(`${CLI} deploy --prod --no-build --dir=${LAST} --message "${onlyData ? 'Datos' : 'Web y datos'} ${new Date().toISOString().slice(0, 10)}"`);

  const [page, leagues] = ['index.html', 'data/leagues.json'].map((f) => readFileSync(`${LAST}/${f}`, 'utf8'));
  const script = page.match(/assets\/index-[\w-]+\.js/)?.[0] ?? '';
  for (let i = 0; i < 6; i++) {
    if ((await live('data/leagues.json')) === leagues && (await live('')).includes(script)) return console.log(`Publicado y comprobado en ${SITE}`);
    await wait(5000);
  }
  throw new Error('Netlify aceptó la publicación, pero la web no muestra todavía los datos nuevos.');
}

main().catch((err: unknown) => {
  console.error(`ERROR: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
});
