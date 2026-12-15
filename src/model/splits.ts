/**
 * Estadísticas descriptivas por equipo y contexto (casa / fuera / total) e
 * históricos de "hit rate" (estilo AdamChoi).
 */

import type { HitRate, Match, TeamSplit, Venue } from '../types';

export interface SplitOptions {
  /** Restringir a una temporada concreta. */
  season?: string;
  /** Solo los últimos N partidos del contexto (tras filtrar por temporada). */
  lastN?: number;
  /** Solo partidos anteriores a esta fecha (por día). */
  asOf?: string;
}

/** Partidos del equipo en el contexto pedido, ordenados por fecha ascendente. */
export function teamMatches(matches: readonly Match[], team: string, venue: Venue): Match[] {
  const out = matches.filter((m) =>
    venue === 'home' ? m.home === team : venue === 'away' ? m.away === team : m.home === team || m.away === team,
  );
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Temporada más reciente en la que el equipo jugó en ese contexto (null si nunca). */
export function latestSeason(matches: readonly Match[], team: string, venue: Venue): string | null {
  const tm = teamMatches(matches, team, venue);
  return tm.length ? tm[tm.length - 1].season : null;
}

export function computeSplit(matches: readonly Match[], team: string, venue: Venue, opts: SplitOptions = {}): TeamSplit {
  let tm = teamMatches(matches, team, venue);
  if (opts.asOf) {
    const cut = opts.asOf.slice(0, 10);
    tm = tm.filter((m) => m.date.slice(0, 10) < cut);
  }
  if (opts.season !== undefined) tm = tm.filter((m) => m.season === opts.season);
  if (opts.lastN !== undefined) tm = tm.slice(Math.max(0, tm.length - opts.lastN));

  let gf = 0, ga = 0, w = 0, d = 0, l = 0;
  let cf = 0, ca = 0, cn = 0;
  let yf = 0, ya = 0, yn = 0;
  for (const m of tm) {
    const isHome = m.home === team;
    const f = isHome ? m.homeGoals : m.awayGoals;
    const a = isHome ? m.awayGoals : m.homeGoals;
    gf += f;
    ga += a;
    if (f > a) w++;
    else if (f === a) d++;
    else l++;
    if (m.homeCorners !== null && m.awayCorners !== null) {
      cf += isHome ? m.homeCorners : m.awayCorners;
      ca += isHome ? m.awayCorners : m.homeCorners;
      cn++;
    }
    if (m.homeYellow !== null && m.awayYellow !== null) {
      yf += isHome ? m.homeYellow : m.awayYellow;
      ya += isHome ? m.awayYellow : m.homeYellow;
      yn++;
    }
  }
  const n = tm.length;
  return {
    team,
    venue,
    played: n,
    goalsFor: gf,
    goalsAgainst: ga,
    cornersFor: cn ? cf : null,
    cornersAgainst: cn ? ca : null,
    yellowFor: yn ? yf : null,
    yellowAgainst: yn ? ya : null,
    avgGoalsFor: n ? gf / n : 0,
    avgGoalsAgainst: n ? ga / n : 0,
    avgCornersFor: cn ? cf / cn : null,
    avgCornersAgainst: cn ? ca / cn : null,
    avgYellowFor: yn ? yf / yn : null,
    avgYellowAgainst: yn ? ya / yn : null,
    wins: w,
    draws: d,
    losses: l,
  };
}

/** Extractores de totales de partido para hitRates. */
export const totalGoals = (m: Match): number => m.homeGoals + m.awayGoals;
export const totalCorners = (m: Match): number | null =>
  m.homeCorners === null || m.awayCorners === null ? null : m.homeCorners + m.awayCorners;
export const totalYellow = (m: Match): number | null =>
  m.homeYellow === null || m.awayYellow === null ? null : m.homeYellow + m.awayYellow;

function rate(values: readonly number[], line: number): HitRate {
  const hits = values.filter((v) => v > line).length;
  return { line, hits, total: values.length, rate: values.length ? hits / values.length : null };
}

/**
 * % de partidos del equipo en el contexto que superaron la línea.
 * Partidos con stat null se ignoran. "season" = temporada más reciente en la
 * que el equipo jugó en ese contexto (con dato disponible).
 */
export function hitRates(
  matches: readonly Match[],
  team: string,
  venue: Venue,
  statFn: (m: Match) => number | null,
  line: number,
): { last5: HitRate; last10: HitRate; season: HitRate } {
  const rows: { season: string; v: number }[] = [];
  for (const m of teamMatches(matches, team, venue)) {
    const v = statFn(m);
    if (v !== null && Number.isFinite(v)) rows.push({ season: m.season, v });
  }
  const vals = rows.map((r) => r.v);
  const season = rows.length ? rows[rows.length - 1].season : null;
  return {
    last5: rate(vals.slice(-5), line),
    last10: rate(vals.slice(-10), line),
    season: rate(season === null ? [] : rows.filter((r) => r.season === season).map((r) => r.v), line),
  };
}
