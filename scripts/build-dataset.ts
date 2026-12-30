/**
 * Combina CSV de football-data.co.uk y las cachés de API-Football y FootyStats y genera:
 *   public/data/leagues/{id}.json  (LeagueData) — ligas con ≥1 partido o fixture
 *   public/data/leagues.json        (LeagueInfo[]) — catálogo completo
 *
 * Reglas: el CSV manda en partidos jugados; la API añade partidos que falten y rellena
 * estadísticas nulas (p.ej. córners en ligas "extra"). Los nombres de equipo se normalizan
 * a la forma de football-data cuando la liga tiene CSV.
 *
 * Uso: npm run build:data
 */
import { existsSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import type { Fixture, LeagueData, LeagueInfo, Match, MatchOdds } from '../src/types';
import { LEAGUES, csvSeasonCode, seasonLabel, splitSeasonStart, type CatalogLeague } from './leagues';
import { resolveTeamName } from './team-aliases';
import { daysBetween, dmyToIso, londonToUtcIso, p, parseCsv, readJson, slug, writeJson } from './lib/util';

type Row = Record<string, string>;

const OUT_LEAGUES = p('public', 'data', 'leagues');
const now = new Date();
const nowIso = now.toISOString();

function readCsv(...parts: string[]): Row[] {
  const file = p(...parts);
  return existsSync(file) ? parseCsv(readFileSync(file, 'utf8')) : [];
}

const int = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};

const num = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 1 ? n : null;
};

/** Cuotas medias de cierre (o de apertura si faltan) de una fila de football-data. */
function csvOdds(r: Record<string, string>): MatchOdds | null {
  const pick = (close: string, open: string) => num(r[close]) ?? num(r[open]);
  const h = pick('AvgCH', 'AvgH');
  const d = pick('AvgCD', 'AvgD');
  const a = pick('AvgCA', 'AvgA');
  if (h === null || d === null || a === null) return null;
  return { h, d, a, o25: pick('AvgC>2.5', 'Avg>2.5'), u25: pick('AvgC<2.5', 'Avg<2.5') };
}

const STAT_KEYS = [
  'homeCorners', 'awayCorners', 'homeYellow', 'awayYellow', 'homeRed', 'awayRed',
  'homeFouls', 'awayFouls', 'homeShots', 'awayShots',
  'homeShotsOnTarget', 'awayShotsOnTarget',
] as const;

/* ---------------- Lectores de fuentes ---------------- */

function mainCsvMatches(lg: CatalogLeague): Match[] {
  if (!lg.csvCode) return [];
  const start = splitSeasonStart(now);
  const out: Match[] = [];
  for (const y of [start - 1, start]) {
    for (const r of readCsv('data', 'raw', 'csv', csvSeasonCode(y), `${lg.csvCode}.csv`)) {
      const date = dmyToIso(r.Date ?? '');
      const hg = int(r.FTHG);
      const ag = int(r.FTAG);
      if (!date || !r.HomeTeam || !r.AwayTeam || hg === null || ag === null) continue;
      out.push({
        id: '',
        date,
        season: seasonLabel(lg, y),
        home: r.HomeTeam,
        away: r.AwayTeam,
        homeGoals: hg,
        awayGoals: ag,
        homeCorners: int(r.HC),
        awayCorners: int(r.AC),
        homeYellow: int(r.HY),
        awayYellow: int(r.AY),
        homeRed: int(r.HR),
        awayRed: int(r.AR),
        homeFouls: int(r.HF),
        awayFouls: int(r.AF),
        homeShots: int(r.HS),
        awayShots: int(r.AS),
        homeShotsOnTarget: int(r.HST),
        awayShotsOnTarget: int(r.AST),
        referee: r.Referee ? r.Referee : null,
        odds: csvOdds(r),
      });
    }
  }
  return out;
}

/** "2026/2027" → "2026-27"; "2026" → "2026". */
function extraSeasonLabel(s: string): string {
  const m = /^(\d{4})\/(\d{4})$/.exec(s.trim());
  return m ? `${m[1]}-${m[2].slice(2)}` : s.trim();
}

interface ExtraInfo {
  matches: Match[];
  country: string | null;
  league: string | null;
}

function extraCsv(lg: CatalogLeague): ExtraInfo {
  if (!lg.csvExtraCode) return { matches: [], country: null, league: null };
  const rows = readCsv('data', 'raw', 'csv', 'extra', `${lg.csvExtraCode}.csv`);
  if (!rows.length) return { matches: [], country: null, league: null };
  // Las dos temporadas más recientes (por fecha máxima).
  const lastDate = new Map<string, string>();
  for (const r of rows) {
    const d = dmyToIso(r.Date ?? '');
    if (d && (!lastDate.has(r.Season) || d > lastDate.get(r.Season)!)) lastDate.set(r.Season, d);
  }
  const keep = new Set([...lastDate.entries()].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 2).map(([s]) => s));
  const last = rows[rows.length - 1];
  const matches: Match[] = [];
  for (const r of rows) {
    if (!keep.has(r.Season)) continue;
    const date = dmyToIso(r.Date ?? '');
    const hg = int(r.HG);
    const ag = int(r.AG);
    if (!date || !r.Home || !r.Away || hg === null || ag === null) continue;
    matches.push({
      id: '', date, season: extraSeasonLabel(r.Season), home: r.Home, away: r.Away,
      homeGoals: hg, awayGoals: ag,
      homeCorners: null, awayCorners: null, homeYellow: null, awayYellow: null, homeRed: null, awayRed: null,
      homeFouls: null, awayFouls: null, homeShots: null, awayShots: null, referee: null,
    });
  }
  return { matches, country: last.Country?.trim() ?? null, league: last.League?.trim() ?? null };
}

const mainFixturesRows = readCsv('data', 'raw', 'csv', 'fixtures.csv');
const extraFixturesRows = readCsv('data', 'raw', 'csv', 'new_league_fixtures.csv');

function csvFixtures(lg: CatalogLeague, extra: ExtraInfo): Fixture[] {
  const out: Fixture[] = [];
  const push = (date: string | null, time: string | undefined, home?: string, away?: string, referee?: string) => {
    if (!date || !home || !away) return;
    out.push({ id: '', date: londonToUtcIso(date, time), home, away, referee: referee || null, round: null });
  };
  if (lg.csvCode) {
    for (const r of mainFixturesRows) if (r.Div === lg.csvCode) push(dmyToIso(r.Date ?? ''), r.Time, r.HomeTeam, r.AwayTeam, r.Referee);
  }
  if (extra.country && extra.league) {
    for (const r of extraFixturesRows) {
      if (r.Country === extra.country && r.League === extra.league) push(dmyToIso(r.Date ?? ''), r.Time, r.Home, r.Away);
    }
  }
  return out;
}

interface ApiNormalized {
  generatedAt?: string;
  matches: Match[];
  fixtures: Fixture[];
}

/* ---------------- Fusión ---------------- */

const pairKey = (home: string, away: string) => `${home}|${away}`;

function findSame<T extends { date: string; home: string; away: string }>(
  index: Map<string, T[]>,
  home: string,
  away: string,
  date: string,
): T | undefined {
  return index.get(pairKey(home, away))?.find((x) => daysBetween(x.date, date) <= 1);
}

function indexBy<T extends { home: string; away: string }>(items: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = pairKey(it.home, it.away);
    (m.get(k) ?? m.set(k, []).get(k)!).push(it);
  }
  return m;
}

function assignIds<T extends { id: string; date: string; home: string; away: string }>(lgId: string, items: T[]): void {
  const seen = new Set<string>();
  for (const it of items) {
    const base = slug(`${lgId}-${it.date.slice(0, 10)}-${it.home}-${it.away}`);
    let id = base;
    for (let n = 2; seen.has(id); n++) id = `${base}-${n}`;
    seen.add(id);
    it.id = id;
  }
}

/** Equipos de primeras divisiones europeas ya construidas: nombres canónicos para competiciones UEFA. */
const europeanTopTeams = new Set<string>();
const isUefa = (lg: CatalogLeague) => lg.id.startsWith('uefa-');
const NON_EUROPE = new Set(['us', 'mx', 'br', 'ar', 'co', 'cl', 'jp', 'kr', 'sa', 'au', 'cn']);

function buildLeague(lg: CatalogLeague): { info: LeagueInfo; data: LeagueData | null } {
  const extra = extraCsv(lg);
  const matches: Match[] = [...mainCsvMatches(lg), ...extra.matches];
  let fixtures: Fixture[] = csvFixtures(lg, extra);
  // Fuentes opcionales (API-Football y FootyStats con clave; ESPN para la jornada que aún no está en el CSV).
  // Se fusionan igual sobre el CSV: solo rellenan huecos o añaden partidos que faltan.
  const apiSources = ['api-normalized', 'footystats-normalized', 'espn-normalized']
    .map((dir) => readJson<ApiNormalized>(p('data', 'cache', dir, `${lg.id}.json`)))
    .filter((x): x is ApiNormalized => x !== null);

  const hasCsv = matches.length > 0 || fixtures.length > 0;
  for (const api of apiSources) {
    // Normaliza nombres API → CSV
    // En competiciones UEFA los nombres se casan con los de las ligas domésticas (para el modo europeo)
    const canonical = isUefa(lg) ? europeanTopTeams : new Set<string>();
    if (!isUefa(lg)) for (const x of [...matches, ...fixtures]) canonical.add(x.home).add(x.away);
    const cache = new Map<string, string>();
    const norm = (n: string) => {
      if (!hasCsv && !isUefa(lg)) return n;
      if (!cache.has(n)) {
        const r = resolveTeamName(n, canonical, isUefa(lg) ? 0.75 : 0.6);
        if (r === n && !canonical.has(n)) console.warn(`    ? ${lg.id}: sin equivalencia CSV para "${n}"`);
        cache.set(n, r);
      }
      return cache.get(n)!;
    };

    const idx = indexBy(matches);
    for (const m of api.matches ?? []) {
      const am: Match = { ...m, home: norm(m.home), away: norm(m.away) };
      const same = findSame(idx, am.home, am.away, am.date);
      if (same) {
        for (const k of STAT_KEYS) if (same[k] == null && am[k] != null) same[k] = am[k];
        if (!same.referee && am.referee) same.referee = am.referee;
      } else {
        matches.push(am);
        (idx.get(pairKey(am.home, am.away)) ?? idx.set(pairKey(am.home, am.away), []).get(pairKey(am.home, am.away))!).push(am);
      }
    }

    const fidx = indexBy(fixtures);
    for (const f of api.fixtures ?? []) {
      const af: Fixture = { ...f, home: norm(f.home), away: norm(f.away) };
      const same = findSame(fidx, af.home, af.away, af.date);
      if (same) {
        same.round ??= af.round;
        same.referee ??= af.referee;
        same.date = af.date; // la hora UTC de la API es más fiable
      } else fixtures.push(af);
    }
  }

  // Fixtures: solo futuros, sin duplicar partidos ya jugados
  const playedIdx = indexBy(matches);
  fixtures = fixtures.filter(
    (f) => Date.parse(f.date) > now.getTime() && !findSame(playedIdx, f.home, f.away, f.date),
  );

  matches.sort((a, b) => a.date.localeCompare(b.date) || a.home.localeCompare(b.home));
  fixtures.sort((a, b) => a.date.localeCompare(b.date) || a.home.localeCompare(b.home));
  assignIds(lg.id, matches);
  assignIds(lg.id, fixtures);

  const hasData = matches.length > 0 || fixtures.length > 0;
  const info: LeagueInfo = {
    id: lg.id,
    name: lg.name,
    country: lg.country,
    countryCode: lg.countryCode,
    tier: lg.tier,
    apiFootballId: lg.apiFootballId,
    csvCode: lg.csvCode,
    matchCount: matches.length,
    fixtureCount: fixtures.length,
    updatedAt: hasData ? nowIso : null,
  };
  return { info, data: hasData ? { league: info, matches, fixtures } : null };
}

/* ---------------- Main ---------------- */

function main() {
  const catalog: LeagueInfo[] = [];
  const written = new Set<string>();
  console.log('Liga        partidos  fixtures  %córners  %tarjetas');
  // Ligas domésticas primero; las UEFA al final para casar sus nombres con los domésticos
  const ordered = [...LEAGUES.filter((l) => !isUefa(l)), ...LEAGUES.filter(isUefa)];
  for (const lg of ordered) {
    const { info, data } = buildLeague(lg);
    if (data && lg.tier === 1 && !isUefa(lg) && !NON_EUROPE.has(lg.countryCode)) {
      for (const m of data.matches) europeanTopTeams.add(m.home).add(m.away);
    }
    catalog.push(info);
    if (!data) continue;
    writeJson(p('public', 'data', 'leagues', `${lg.id}.json`), data);
    written.add(`${lg.id}.json`);
    const pct = (k: keyof Match) =>
      data.matches.length ? Math.round((100 * data.matches.filter((m) => m[k] !== null).length) / data.matches.length) : 0;
    console.log(
      `${lg.id.padEnd(10)} ${String(info.matchCount).padStart(9)} ${String(info.fixtureCount).padStart(9)} ` +
        `${String(pct('homeCorners')).padStart(8)}% ${String(pct('homeYellow')).padStart(9)}%`,
    );
  }
  // Elimina ficheros obsoletos de ligas del catálogo que ya no tienen datos
  if (existsSync(OUT_LEAGUES)) {
    const ids = new Set(LEAGUES.map((l) => `${l.id}.json`));
    for (const f of readdirSync(OUT_LEAGUES)) if (ids.has(f) && !written.has(f)) unlinkSync(p('public', 'data', 'leagues', f));
  }
  writeJson(p('public', 'data', 'leagues.json'), catalog, true);
  const withData = catalog.filter((c) => c.matchCount || c.fixtureCount).length;
  console.log(`\n${withData}/${catalog.length} ligas con datos → public/data/leagues.json`);
}

main();
