/** Estado de la app en la dirección, para poder compartir un partido y usar atrás / adelante. */
export type Mode = 'pronosticos' | 'datos';

export interface Route {
  mode: Mode;
  league: string | null;
  home: string | null;
  away: string | null;
  /** Liga nacional de cada equipo (solo en cruces europeos). */
  homeLeague: string | null;
  awayLeague: string | null;
  date: string | null;
  referee: string | null;
  /** Pestaña abierta. */
  tab: string | null;
}

/** Campo → parámetro de la dirección. */
const PARAMS: [keyof Omit<Route, 'mode'>, string][] = [
  ['league', 'liga'],
  ['homeLeague', 'liga-local'],
  ['home', 'local'],
  ['awayLeague', 'liga-visitante'],
  ['away', 'visitante'],
  ['date', 'fecha'],
  ['referee', 'arbitro'],
  ['tab', 'ver'],
];

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const route: Route = {
    mode: q.get('modo') === 'datos' ? 'datos' : 'pronosticos',
    league: null, home: null, away: null, homeLeague: null, awayLeague: null, date: null, referee: null, tab: null,
  };
  for (const [key, name] of PARAMS) route[key] = q.get(name) || null;
  if (route.date && !/^\d{4}-\d{2}-\d{2}$/.test(route.date)) route.date = null;
  return route;
}

export function buildSearch(r: Partial<Route>): string {
  const q = new URLSearchParams();
  if (r.mode === 'datos') q.set('modo', 'datos');
  for (const [key, name] of PARAMS) if (r[key]) q.set(name, r[key]!);
  const s = q.toString();
  return s ? `?${s}` : '';
}
