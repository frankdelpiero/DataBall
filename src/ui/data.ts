/** Carga de datos estáticos (fetch relativo, base './'). */
import type { AnalysisData, AnalysisInfo, LeagueData, LeagueInfo, StyleFile } from '../types';
import { teamLabel } from './teamNames';

async function getJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    // La caché la gobierna netlify.toml (/data/* se revalida siempre)
    res = await fetch(url);
  } catch {
    throw new Error('No se pudo conectar para descargar los datos.');
  }
  if (!res.ok) throw new Error(`No se pudieron cargar los datos (HTTP ${res.status}).`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('Los datos recibidos no tienen un formato válido.');
  }
}

export function loadLeagues(): Promise<LeagueInfo[]> {
  return getJson<LeagueInfo[]>('./data/leagues.json');
}

/** Ligas con análisis de datos, por id. Si no se puede leer, la app sigue funcionando sin análisis. */
export async function loadAnalysisIndex(): Promise<Map<string, AnalysisInfo>> {
  try {
    const list = await getJson<AnalysisInfo[]>('./data/analysis/index.json');
    return new Map(list.map((x) => [x.leagueId, x]));
  } catch {
    return new Map();
  }
}

/** Cambia en su sitio los nombres de la fuente por los visibles. */
function relabel(items: { home: string; away: string }[]): void {
  for (const x of items) {
    x.home = teamLabel(x.home);
    x.away = teamLabel(x.away);
  }
}

export async function loadAnalysis(id: string): Promise<AnalysisData> {
  const data = await getJson<AnalysisData>(`./data/analysis/${encodeURIComponent(id)}.json`);
  for (const t of data.teams) t.name = teamLabel(t.name);
  for (const p of data.players) p.team = teamLabel(p.team);
  relabel(data.matches);
  return data;
}

export interface LeagueBundle {
  data: LeagueData;
  styles: StyleFile | null;
}

const bundles = new Map<string, Promise<LeagueBundle>>();

async function loadStyles(id: string): Promise<StyleFile | null> {
  try {
    const res = await fetch(`./data/styles/${encodeURIComponent(id)}.json`);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    // El servidor de desarrollo puede devolver index.html para rutas inexistentes.
    if (ct.includes('text/html')) return null;
    const json = (await res.json()) as StyleFile;
    if (!Array.isArray(json?.teams)) return null;
    for (const t of json.teams) t.team = teamLabel(t.team);
    return json;
  } catch {
    return null;
  }
}

export function loadLeague(id: string): Promise<LeagueBundle> {
  let p = bundles.get(id);
  if (!p) {
    p = Promise.all([getJson<LeagueData>(`./data/leagues/${encodeURIComponent(id)}.json`), loadStyles(id)]).then(
      ([data, styles]) => {
        relabel(data.matches);
        relabel(data.fixtures);
        return { data, styles };
      },
    );
    p.catch(() => bundles.delete(id));
    bundles.set(id, p);
  }
  return p;
}
