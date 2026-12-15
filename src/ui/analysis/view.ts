/** Modo «Análisis de datos»: pestañas, ámbito de ligas, cobertura y pestaña dentro del partido. */
import type { AnalysisInfo, LeagueInfo } from '../../types';
import { hideTip, mountCharts } from '../charts';
import { loadAnalysis } from '../data';
import { h, replaceChildren, status, type Child } from '../dom';
import { isEuropean } from '../leagueSelector';
import { teamPicker } from '../teamPicker';
import { compareView, defaultCompare, type CompareState } from './compare';
import { defaultExplore, exploreView, type ExploreState } from './explore';
import { defaultMatches, matchesView, type MatchesState } from './matches';
import { COVERAGE, fullDate, selectField, toLoaded, type LoadedLeague, type Option, type Row } from './shared';

export interface AnalysisContext {
  leagues: LeagueInfo[];
  /** Ligas con análisis, por id. */
  index: Map<string, AnalysisInfo>;
}

type Tab = 'explorar' | 'comparar' | 'partidos';
const TABS: [Tab, string][] = [
  ['explorar', 'Explorar'],
  ['comparar', 'Comparar dos equipos'],
  ['partidos', 'Partidos'],
];
type Scope = 'liga' | 'top5' | 'todas';
const TOP5 = ['esp-1', 'eng-1', 'ita-1', 'ger-1', 'fra-1'];

/** Se conserva al cambiar de liga o de modo. */
export interface AnalysisState {
  tab: Tab;
  scope: Scope;
  a: string;
  b: string;
  explore: ExploreState;
  compare: CompareState;
  matches: MatchesState;
}
export const defaultAnalysis = (): AnalysisState => ({
  tab: 'explorar',
  scope: 'liga',
  a: '',
  b: '',
  explore: defaultExplore(),
  compare: defaultCompare(),
  matches: defaultMatches(),
});
/** Al cambiar de liga, lo elegido en la anterior (equipos, partido…) deja de tener sentido. */
export function forgetLeague(st: AnalysisState): void {
  st.a = st.b = '';
  Object.assign(st.explore, { team: '', highlight: '' });
  Object.assign(st.matches, { team: '', match: '' });
}

const loaded = new Map<string, LoadedLeague>();
async function load(ids: string[], ctx: AnalysisContext): Promise<LoadedLeague[]> {
  return Promise.all(
    ids.map(async (id) => {
      const info = ctx.leagues.find((l) => l.id === id);
      if (!info) throw new Error('Liga desconocida.');
      const hit = loaded.get(id) ?? toLoaded(info, await loadAnalysis(id));
      loaded.set(id, hit);
      return hit;
    }),
  );
}

/** Repinta `host` sin perder el foco ni la posición de la página. */
function repaint(host: HTMLElement, children: (Child | Child[])[]): void {
  const controls = () => [...host.querySelectorAll<HTMLElement>('button, select')];
  const focused = controls().indexOf(document.activeElement as HTMLElement);
  const y = window.scrollY;
  hideTip();
  replaceChildren(host, ...children);
  mountCharts(host);
  window.scrollTo({ top: y, behavior: 'instant' });
  if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
}

/* ------------------------------- Cobertura ------------------------------ */

const levelOf = (id: string, ctx: AnalysisContext) => ctx.index.get(id)?.level ?? 'no';

/** Tarjeta lateral: qué ligas tienen análisis, cuáles parcial y cuáles no. */
export function coverageCard(ctx: AnalysisContext, current: string, onPick: (id: string) => void): HTMLElement {
  const withData = ctx.leagues.filter((l) => l.matchCount > 0 && !isEuropean(l));
  const group = (level: 'completo' | 'parcial') => [
    h('div', { class: 'coverage__group' }, h('span', { class: COVERAGE[level].badge }, COVERAGE[level].text)),
    h(
      'div',
      { class: 'coverage__list' },
      withData
        .filter((l) => levelOf(l.id, ctx) === level)
        .map((l) =>
          h(
            'button',
            { type: 'button', class: 'euro-chip', 'aria-pressed': l.id === current ? 'true' : 'false', onclick: () => onPick(l.id) },
            l.name,
            h('small', null, l.country),
          ),
        ),
    ),
    level === 'parcial' ? h('p', { class: 'coverage__none', style: 'margin-top:8px' }, 'Sin intercepciones, duelos, centros ni otras métricas avanzadas: la fuente no las publica.') : null,
  ];
  const without = withData.filter((l) => levelOf(l.id, ctx) === 'no').sort((a, b) => a.country.localeCompare(b.country, 'es') || a.tier - b.tier);
  // En móvil va plegada para que el análisis quede a la vista
  return h(
    'details',
    { class: 'card coverage', open: !window.matchMedia('(max-width: 899px)').matches },
    h('summary', { class: 'section-title' }, 'Ligas con análisis de datos'),
    ...group('completo'),
    ...group('parcial'),
    h('div', { class: 'coverage__group' }, h('span', { class: COVERAGE.no.badge }, `${COVERAGE.no.text} (${without.length})`)),
    h('p', { class: 'coverage__none' }, `Solo tienen pronósticos: ${without.map((l) => `${l.name} (${l.country})`).join(', ')}.`),
  );
}

/* -------------------------------- Vista --------------------------------- */

function pickTeams(leagues: LoadedLeague[], st: AnalysisState): [Row, Row] {
  const all = leagues.flatMap((l) => l.teams).sort((x, y) => x.rank - y.rank || y.points - x.points);
  const a = all.find((t) => t.id === st.a) ?? all.find((t) => t.id !== st.b) ?? all[0];
  const wanted = all.find((t) => t.id === st.b);
  const b = wanted && wanted !== a ? wanted : (all.find((t) => t !== a) ?? all[0]);
  [st.a, st.b] = [a.id, b.id];
  return [a, b];
}

export interface ForecastRequest {
  leagueId: string;
  home: string;
  away: string;
}

/**
 * Pinta el análisis de una liga en `host`. `alive` evita escribir si entretanto se cambió de vista.
 */
export async function renderAnalysis(
  host: HTMLElement,
  league: LeagueInfo,
  ctx: AnalysisContext,
  st: AnalysisState,
  alive: () => boolean,
  onForecast: (r: ForecastRequest) => void,
): Promise<void> {
  const paint = async (): Promise<void> => {
    const ids = st.scope === 'liga' ? [league.id] : [...ctx.index.keys()].filter((id) => st.scope === 'todas' || TOP5.includes(id));
    const own = levelOf(league.id, ctx);
    const scopes: Option[] = [
      ['liga', own === 'no' ? `${league.name} (sin análisis)` : `Solo ${league.name}`, own === 'no'],
      ['top5', 'Las 5 grandes ligas'],
      ['todas', 'Todas las ligas con análisis'],
    ];
    const header = (hint: string) =>
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'line-head' },
          h('div', null, h('h2', { class: 'an-title' }, 'Análisis de datos'), h('p', { class: 'an-hint', style: 'margin-top:4px' }, hint)),
          ctx.index.size
            ? selectField('Ligas incluidas', scopes, st.scope, (v) => {
                st.scope = v as Scope;
                forgetLeague(st);
                void paint();
              })
            : null,
        ),
      );

    if (st.scope === 'liga' && own === 'no') {
      repaint(host, [
        h(
          'div',
          { class: 'card stack' },
          header(`${league.name} · ${league.country}`),
          h(
            'p',
            { class: 'notice notice--warn' },
            isEuropean(league)
              ? `El análisis de datos se hace por liga nacional. Para un cruce de ${league.name}, crea el enfrentamiento en «Pronósticos» y abre su pestaña «Análisis»: funciona si las ligas de los dos equipos tienen datos.`
              : `${league.name} (${league.country}) no tiene análisis de datos: nuestras fuentes no ofrecen a la vez xG por partido y estadísticas de equipos y jugadores de esta liga. Sus pronósticos siguen disponibles.`,
          ),
          h('p', { class: 'an-hint' }, 'Elige una de las ligas con análisis en el panel lateral, o amplía arriba las ligas incluidas.'),
        ),
      ]);
      return;
    }

    let leagues: LoadedLeague[];
    try {
      if (!ids.every((id) => loaded.has(id))) repaint(host, [status('Cargando análisis de datos…')]);
      leagues = await load(ids, ctx);
    } catch (err) {
      if (alive()) repaint(host, [status(err instanceof Error ? err.message : 'No se pudo cargar el análisis.', 'error')]);
      return;
    }
    if (!alive()) return;

    const until = leagues.map((l) => l.data.until).sort().at(-1) ?? '';
    const names = st.scope === 'liga' ? `${league.name} · ${league.country}` : scopes.find(([v]) => v === st.scope)?.[1];
    const tabs = h(
      'div',
      { class: 'tablist', role: 'tablist', 'aria-label': 'Secciones del análisis de datos' },
      TABS.map(([key, label]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'tab',
            role: 'tab',
            'aria-selected': st.tab === key ? 'true' : 'false',
            onclick: () => {
              st.tab = key;
              void paint();
            },
          },
          label,
        ),
      ),
    );
    const partial = st.scope === 'liga' && own === 'parcial';
    repaint(host, [
      h(
        'div',
        { class: 'card stack' },
        header(`${names}, temporada ${leagues[0].data.season}. Partidos hasta el ${fullDate(until)}.`),
        partial ? h('p', { class: 'notice notice--warn' }, h('strong', null, `${COVERAGE.parcial.text}. `), COVERAGE.parcial.detail) : null,
        tabs,
      ),
      body(leagues),
      h(
        'p',
        { class: 'muted small', style: 'margin:0' },
        'Fuentes: ESPN (equipos y jugadores), football-data.co.uk (partidos y xG) y Fantasy Premier League (xG y xA por jugador, solo Premier). ' +
          '«Por 90» divide entre partidos jugados (equipos) o entre minutos (jugadores). Quien cambió de club dentro de la liga figura en el actual con todos sus datos.',
      ),
    ]);
  };

  const update =
    <S extends object>(state: S) =>
    (change: Partial<S>) => {
      Object.assign(state, change);
      void paint();
    };

  const body = (leagues: LoadedLeague[]): HTMLElement[] => {
    if (st.tab === 'explorar') return exploreView(leagues, st.explore, update(st.explore));
    if (st.tab === 'partidos') return matchesView(leagues, st.matches, update(st.matches));
    const [a, b] = pickTeams(leagues, st);
    const picker = (label: string, key: 'a' | 'b', value: Row, other: Row) =>
      teamPicker({
        label,
        placeholder: 'Elige equipo…',
        value: value.id,
        options: leagues.flatMap((l) =>
          [...l.teams]
            .sort((x, y) => x.name.localeCompare(y.name, 'es'))
            .map((t) => ({ value: t.id, label: t.name, kitTeam: t.name, group: l.info.name, disabled: t === other })),
        ),
        onChange: (v) => {
          st[key] = v;
          void paint();
        },
      }).el;
    return [
      h(
        'div',
        { class: 'card stack' },
        h('div', { class: 'an-vs' }, picker('Equipo A', 'a', a, b), h('span', null, 'VS'), picker('Equipo B', 'b', b, a)),
        a.league === b.league
          ? h(
              'button',
              { type: 'button', class: 'btn', onclick: () => onForecast({ leagueId: a.league.info.id, home: a.name, away: b.name }) },
              `Ver pronóstico de ${a.name} – ${b.name}`,
            )
          : null,
      ),
      ...compareView(a, b, st.compare, update(st.compare)),
    ];
  };

  await paint();
}

/* ------------------------ Pestaña dentro del partido --------------------- */

export interface MatchSide {
  leagueId: string;
  team: string;
}

/** Contenido de la pestaña «Análisis» de un partido; avisa si alguna de las ligas no tiene datos. */
export function matchAnalysis(home: MatchSide, away: MatchSide, ctx: AnalysisContext, st: CompareState): HTMLElement {
  const host = h('div', { class: 'stack', style: 'gap:14px' });
  const nameOf = (id: string) => {
    const l = ctx.leagues.find((x) => x.id === id);
    return l ? `${l.name} (${l.country})` : id;
  };
  const ids = [...new Set([home.leagueId, away.leagueId])];
  const missing = ids.filter((id) => !ctx.index.has(id));
  if (missing.length) {
    const available = [...ctx.index.keys()].map(nameOf).join(', ');
    replaceChildren(
      host,
      h('p', { class: 'notice notice--warn' }, `${missing.map(nameOf).join(' y ')}: sin análisis de datos. Nuestras fuentes no ofrecen a la vez xG por partido y estadísticas de equipos y jugadores.`),
      h('p', { class: 'an-hint' }, available ? `Disponible en: ${available}.` : 'Todavía no se han generado datos de análisis.'),
    );
    return host;
  }
  replaceChildren(host, status('Cargando análisis de datos…'));
  void load(ids, ctx)
    .then((leagues) => {
      const find = (s: MatchSide) => leagues.find((l) => l.info.id === s.leagueId)?.teams.find((t) => t.name === s.team);
      const [a, b] = [find(home), find(away)];
      if (!a || !b) {
        const lost = [!a ? home.team : null, !b ? away.team : null].filter(Boolean).join(' y ');
        replaceChildren(host, h('p', { class: 'notice' }, `${lost}: sin estadísticas de la temporada en curso en su liga.`));
        return;
      }
      const partial = ids.filter((id) => ctx.index.get(id)?.level === 'parcial');
      const paint = (): void =>
        repaint(host, [
          partial.length ? h('p', { class: 'notice notice--warn' }, h('strong', null, `${COVERAGE.parcial.text} en ${partial.map(nameOf).join(' y ')}. `), COVERAGE.parcial.detail) : null,
          compareView(a, b, st, (change) => {
            Object.assign(st, change);
            paint();
          }),
        ]);
      paint();
    })
    .catch((err: unknown) => replaceChildren(host, status(err instanceof Error ? err.message : 'No se pudo cargar el análisis.', 'error')));
  return host;
}
