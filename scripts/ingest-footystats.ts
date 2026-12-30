/**
 * Fuente opcional: API de FootyStats (de pago; https://footystats.org/api/).
 * Se activa solo si FOOTYSTATS_API_KEY está en .env. Sin clave no hace nada.
 *
 *   1. npm run ingest:footystats -- --list      → muestra ligas y season_id de tu plan
 *   2. En .env: FOOTYSTATS_LEAGUES=esp-1:1234,eng-1:5678   (idDeLaLiga:season_id)
 *   3. npm run ingest
 *
 * Salida: data/cache/footystats-normalized/{liga}.json (mismo formato que la de API-Football).
 *
 * AVISO: los nombres de campo de la respuesta no se han podido verificar contra la API
 * real. Si no coinciden, el script falla mostrando los campos recibidos y no escribe nada.
 */
import type { Fixture, Match } from '../src/types';
import { LEAGUES, seasonLabel, splitSeasonStart, type CatalogLeague } from './leagues';
import { USER_AGENT, loadEnv, p, sleep, writeJson } from './lib/util';

const BASE = 'https://api.football-data-api.com';
const REQUIRED = ['home_name', 'away_name', 'date_unix', 'status', 'homeGoalCount', 'awayGoalCount'];
const PER_PAGE = 500;

type Raw = Record<string, unknown>;
interface Page {
  success?: boolean;
  data?: Raw[];
  pager?: { max_page?: number };
}

async function get(path: string, params: Record<string, string>, key: string): Promise<Page> {
  const url = `${BASE}/${path}?${new URLSearchParams({ ...params, key })}`;
  // La URL lleva la clave: nunca se imprime.
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`FootyStats ${path}: HTTP ${res.status}`);
  const body = (await res.json()) as Page;
  if (body.success === false || !Array.isArray(body.data)) throw new Error(`FootyStats ${path}: respuesta sin datos (¿clave o plan?)`);
  return body;
}

/** Entero ≥0; FootyStats usa valores negativos para "sin dato". */
const stat = (v: unknown): number | null => {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  return v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

function normalize(lg: CatalogLeague, rows: Raw[]): { matches: Match[]; fixtures: Fixture[] } {
  const missing = REQUIRED.filter((k) => !(k in rows[0]));
  if (missing.length) {
    throw new Error(`Formato no reconocido: faltan ${missing.join(', ')}.\nCampos recibidos: ${Object.keys(rows[0]).join(', ')}`);
  }
  const season = seasonLabel(lg, lg.calendarYear ? new Date().getUTCFullYear() : splitSeasonStart());
  const matches: Match[] = [];
  const fixtures: Fixture[] = [];
  for (const r of rows) {
    const unix = Number(r.date_unix);
    const home = String(r.home_name ?? '');
    const away = String(r.away_name ?? '');
    if (!home || !away || !Number.isFinite(unix) || unix <= 0) continue;
    const iso = new Date(unix * 1000).toISOString().replace('.000Z', 'Z');
    if (r.status === 'incomplete') {
      fixtures.push({ id: '', date: iso, home, away, referee: null, round: null });
      continue;
    }
    const hg = stat(r.homeGoalCount);
    const ag = stat(r.awayGoalCount);
    if (r.status !== 'complete' || hg === null || ag === null) continue;
    matches.push({
      id: '', date: iso.slice(0, 10), season, home, away, homeGoals: hg, awayGoals: ag,
      homeCorners: stat(r.team_a_corners), awayCorners: stat(r.team_b_corners),
      homeYellow: stat(r.team_a_yellow_cards), awayYellow: stat(r.team_b_yellow_cards),
      homeRed: stat(r.team_a_red_cards), awayRed: stat(r.team_b_red_cards),
      homeFouls: stat(r.team_a_fouls), awayFouls: stat(r.team_b_fouls),
      homeShots: stat(r.team_a_shots), awayShots: stat(r.team_b_shots),
      homeShotsOnTarget: stat(r.team_a_shotsOnTarget), awayShotsOnTarget: stat(r.team_b_shotsOnTarget),
      referee: null,
    });
  }
  return { matches, fixtures };
}

async function main(): Promise<void> {
  loadEnv();
  const key = process.env.FOOTYSTATS_API_KEY?.trim();
  if (!key) {
    console.log('FootyStats: sin FOOTYSTATS_API_KEY, se omite.');
    return;
  }
  if (process.argv.includes('--list')) {
    const list = await get('league-list', { chosen_leagues_only: 'true' }, key);
    for (const l of list.data!) console.log(JSON.stringify(l));
    return;
  }
  const wanted = (process.env.FOOTYSTATS_LEAGUES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!wanted.length) {
    console.log('FootyStats: falta FOOTYSTATS_LEAGUES (ejecuta `npm run ingest:footystats -- --list`).');
    return;
  }
  for (const entry of wanted) {
    const [leagueId, seasonId] = entry.split(':');
    const lg = LEAGUES.find((l) => l.id === leagueId);
    if (!lg || !/^\d+$/.test(seasonId ?? '')) {
      console.warn(`FootyStats: entrada no válida "${entry}" (formato liga:season_id).`);
      continue;
    }
    const rows: Raw[] = [];
    for (let page = 1, max = 1; page <= max; page++) {
      const body = await get('league-matches', { season_id: seasonId, max_per_page: String(PER_PAGE), page: String(page) }, key);
      rows.push(...body.data!);
      max = body.pager?.max_page ?? 1;
      await sleep(500);
    }
    if (!rows.length) continue;
    const out = normalize(lg, rows);
    writeJson(p('data', 'cache', 'footystats-normalized', `${lg.id}.json`), { generatedAt: new Date().toISOString(), ...out });
    console.log(`FootyStats ${lg.id}: ${out.matches.length} partidos, ${out.fixtures.length} por jugar.`);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
