/**
 * Rellena con ESPN los partidos recientes que football-data.co.uk aún no ha publicado y
 * el calendario de los próximos 14 días (el CSV solo trae 2 o 3).
 *
 *   npx tsx scripts/ingest-espn.ts            → todas las ligas con código de ESPN
 *   npx tsx scripts/ingest-espn.ts esp-1      → solo esa liga
 *
 * Para cada liga busca los días entre el último partido del CSV de la temporada y ayer
 * (como mucho 21 días) y guarda los partidos terminados en
 * data/cache/espn-normalized/{leagueId}.json  { matches, fixtures }.
 * build-dataset los fusiona como las demás fuentes: si el CSV trae después el mismo
 * partido, manda el CSV y ESPN solo rellena huecos.
 *
 * Comprobado contra football-data en 2026-27 (LaLiga, Premier, Serie A, Bundesliga;
 * 532 partidos): marcador 100 %, córners 96,6 % idénticos (todos a ±1), amarillas 90,2 %
 * idénticas (ESPN da 0,1 menos por partido de media), rojas 99,1 %, faltas 97,7 %.
 */

import { existsSync, readFileSync } from 'node:fs';
import type { Fixture, Match } from '../src/types';
import { LEAGUES, csvSeasonCode, seasonLabel, splitSeasonStart } from './leagues';
import { ESPN, ESPN_ALIASES } from './lib/espn';
import { dmyToIso, p, parseCsv, writeJson } from './lib/util';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const MAX_DAYS = 21;
/** Días de calendario que se piden por delante. */
const FIXTURE_DAYS = 14;
/** Ligas que se consultan a la vez. */
const THREADS = 5;
const OUT_DIR = p('data', 'cache', 'espn-normalized');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

interface EspnTeam {
  homeAway: 'home' | 'away';
  score?: string;
  team: { id: string; displayName: string };
}
interface EspnEvent {
  id: string;
  date: string;
  status: { type: { name: string } };
  competitions: { competitors: EspnTeam[] }[];
}
interface EspnSummary {
  boxscore?: { teams?: { team: { id: string }; statistics?: { name: string; displayValue: string }[] }[] };
  gameInfo?: { officials?: { displayName?: string; position?: { name?: string } }[] };
}

async function get<T>(url: string): Promise<T | null> {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'DataBall/1.0' } });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404 || res.status === 400) return null;
    } catch {
      /* reintento */
    }
    await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
  return null;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const ymd = (iso: string) => iso.replace(/-/g, '');
const int = (v: string | undefined) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? Math.round(n) : null;
};

/** Última fecha del CSV de la temporada en curso (football-data). */
function lastCsvDate(csvCode: string): string | null {
  const file = p('data', 'raw', 'csv', csvSeasonCode(splitSeasonStart()), `${csvCode}.csv`);
  if (!existsSync(file)) return null;
  let last: string | null = null;
  for (const r of parseCsv(readFileSync(file, 'utf8'))) {
    const d = dmyToIso(r.Date ?? '');
    if (d && r.FTHG !== '' && (!last || d > last)) last = d;
  }
  return last;
}

const teamName = (n: string) => ESPN_ALIASES[n] ?? n;

/** Próximos partidos: ESPN rechaza los rangos de días, así que se piden los meses que abarcan la ventana. */
async function upcoming(slug: string): Promise<Fixture[]> {
  const now = Date.now();
  const until = now + FIXTURE_DAYS * 86400000;
  const months = [...new Set([now, until].map((t) => ymd(isoDay(new Date(t))).slice(0, 6)))];
  const boards = await Promise.all(months.map((m) => get<{ events?: EspnEvent[] }>(`${SITE}/${slug}/scoreboard?dates=${m}`)));
  return boards
    .flatMap((b) => b?.events ?? [])
    .filter((e) => e.status.type.name === 'STATUS_SCHEDULED' && Date.parse(e.date) > now && Date.parse(e.date) <= until)
    .flatMap((e) => {
      const side = (k: 'home' | 'away') => e.competitions[0]?.competitors.find((t) => t.homeAway === k)?.team.displayName;
      const [home, away] = [side('home'), side('away')];
      return home && away
        ? [{ id: '', date: new Date(e.date).toISOString(), home: teamName(home), away: teamName(away), referee: null, round: null }]
        : [];
    });
}

async function league(id: string, slug: string): Promise<void> {
  const lg = LEAGUES.find((l) => l.id === id);
  if (!lg?.csvCode) return;
  const last = lastCsvDate(lg.csvCode);
  if (!last) {
    console.log(`  · ${id}: sin CSV de la temporada, se omite`);
    return;
  }
  const yesterday = new Date(Date.now() - 86400000);
  const from = new Date(Math.max(new Date(`${last}T00:00:00Z`).getTime() + 86400000, yesterday.getTime() - (MAX_DAYS - 1) * 86400000));
  const days: string[] = [];
  for (let d = from; isoDay(d) <= isoDay(yesterday); d = new Date(d.getTime() + 86400000)) days.push(isoDay(d));

  const matches: Match[] = [];
  for (const day of days) {
    const board = await get<{ events?: EspnEvent[] }>(`${SITE}/${slug}/scoreboard?dates=${ymd(day)}`);
    for (const e of board?.events ?? []) {
      if (e.status.type.name !== 'STATUS_FULL_TIME' && e.status.type.name !== 'STATUS_FINAL_AET' && e.status.type.name !== 'STATUS_FINAL_PEN') continue;
      const comp = e.competitions[0];
      const h = comp.competitors.find((t) => t.homeAway === 'home');
      const a = comp.competitors.find((t) => t.homeAway === 'away');
      const hg = int(h?.score), ag = int(a?.score);
      if (!h || !a || hg === null || ag === null) continue;
      const sum = await get<EspnSummary>(`${SITE}/${slug}/summary?event=${e.id}`);
      const stat = (teamId: string, name: string) =>
        int(sum?.boxscore?.teams?.find((t) => t.team.id === teamId)?.statistics?.find((s) => s.name === name)?.displayValue);
      const referee = sum?.gameInfo?.officials?.find((o) => /referee/i.test(o.position?.name ?? '') || !o.position)?.displayName ?? null;
      const date = e.date.slice(0, 10);
      matches.push({
        id: '',
        date,
        season: seasonLabel(lg, splitSeasonStart(new Date(`${date}T12:00:00Z`))),
        home: teamName(h.team.displayName),
        away: teamName(a.team.displayName),
        homeGoals: hg,
        awayGoals: ag,
        homeCorners: stat(h.team.id, 'wonCorners'),
        awayCorners: stat(a.team.id, 'wonCorners'),
        homeYellow: stat(h.team.id, 'yellowCards'),
        awayYellow: stat(a.team.id, 'yellowCards'),
        homeRed: stat(h.team.id, 'redCards'),
        awayRed: stat(a.team.id, 'redCards'),
        homeFouls: stat(h.team.id, 'foulsCommitted'),
        awayFouls: stat(a.team.id, 'foulsCommitted'),
        homeShots: stat(h.team.id, 'totalShots'),
        awayShots: stat(a.team.id, 'totalShots'),
        homeShotsOnTarget: stat(h.team.id, 'shotsOnTarget'),
        awayShotsOnTarget: stat(a.team.id, 'shotsOnTarget'),
        referee,
      });
    }
  }
  const fixtures = await upcoming(slug);
  writeJson(`${OUT_DIR}/${id}.json`, { generatedAt: new Date().toISOString(), source: 'ESPN', from: days[0] ?? null, matches, fixtures });
  console.log(`  ✓ ${id}: CSV hasta ${last} · ESPN ${days.length ? `${days[0]} → ${days[days.length - 1]}` : 'al día'} · ${matches.length} partidos nuevos · ${fixtures.length} próximos`);
}

console.log('ESPN · partidos recientes que faltan en football-data');
const queue = Object.entries(ESPN).filter(([id]) => !only.length || only.includes(id));
await Promise.all(
  Array.from({ length: THREADS }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await league(...next);
  }),
);
