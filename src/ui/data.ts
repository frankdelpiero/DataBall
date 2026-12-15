/** Carga de datos estáticos (fetch relativo, base './'). */
import type { AnalysisData, AnalysisInfo, LeagueData, LeagueInfo, StyleFile } from '../types';

async function getJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-cache' });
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

export function loadAnalysis(id: string): Promise<AnalysisData> {
  return getJson<AnalysisData>(`./data/analysis/${encodeURIComponent(id)}.json`);
}

export interface LeagueBundle {
  data: LeagueData;
  styles: StyleFile | null;
}

const bundles = new Map<string, Promise<LeagueBundle>>();

async function loadStyles(id: string): Promise<StyleFile | null> {
  try {
    const res = await fetch(`./data/styles/${encodeURIComponent(id)}.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    // El servidor de desarrollo puede devolver index.html para rutas inexistentes.
    if (ct.includes('text/html')) return null;
    const json = (await res.json()) as StyleFile;
    return Array.isArray(json?.teams) ? json : null;
  } catch {
    return null;
  }
}

export function loadLeague(id: string): Promise<LeagueBundle> {
  let p = bundles.get(id);
  if (!p) {
    p = Promise.all([getJson<LeagueData>(`./data/leagues/${encodeURIComponent(id)}.json`), loadStyles(id)]).then(
      ([data, styles]) => ({ data, styles }),
    );
    p.catch(() => bundles.delete(id));
    bundles.set(id, p);
  }
  return p;
}
