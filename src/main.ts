import './styles/app.css';
import './styles/analysis.css';
import type { AnalysisInfo, Fixture, LeagueInfo, Prediction } from './types';
import { leagueRates, predict, predictCross } from './model/index';
import { h, replaceChildren, status, store } from './ui/dom';
import { loadAnalysisIndex, loadLeague, loadLeagues, type LeagueBundle } from './ui/data';
import { themeToggle } from './ui/theme';
import { isEuropean, leagueSelector, type LeagueSelector } from './ui/leagueSelector';
import { currentTeams, leagueHome, manualFixture, matchForm, upcoming, type FixtureChoice, type MatchForm } from './ui/leaguePanel';
import { crossPanel, leagueOriginLabel, type CrossPanel, type CrossRequest } from './ui/crossPanel';
import { installShirtDefs, loadKits } from './ui/kits';
import { defaultViewState, isTab, matchView } from './ui/matchView';
import type { AnalysisContext, AnalysisState, ForecastRequest } from './ui/analysis/view';
import { buildSearch, parseRoute, type Mode, type Route } from './ui/route';
import { todayLocal } from './ui/format';

const LEAGUE_KEY = 'ap.league';
const MODES: [Mode, string][] = [
  ['pronosticos', 'Pronósticos'],
  ['datos', 'Datos'],
];

/* --------------------------------- Página -------------------------------- */

/** La «D» del área grande: poste, arco y punto de penalti. */
function brandMark(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 28 32', class: 'brand__mark', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const d = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ d: 'M4 5h7a11 11 0 0 1 0 22H4z', fill: 'none', stroke: 'currentColor', 'stroke-width': '4' })) d.setAttribute(k, v);
  const spot = document.createElementNS(ns, 'circle');
  for (const [k, v] of Object.entries({ cx: '12', cy: '16', r: '2.6', fill: 'currentColor' })) spot.setAttribute(k, v);
  svg.append(d, spot);
  return svg;
}

const modeButtons = MODES.map(([key, label]) => h('button', { type: 'button', 'data-mode': key, onclick: () => setMode(key) }, label));
const leagueSlot = h('div', { class: 'selector__league' });
const formSlot = h('div', { class: 'selector__form' });
const panel = h('main', { class: 'panel', id: 'contenido' });
/** Bajo el partido (o sola, si no hay ninguno abierto): la portada de la liga. */
const homeSlot = h('div', { class: 'panel' });

replaceChildren(
  document.getElementById('app')!,
  h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'wrap site-header__inner' },
      h('h1', { class: 'brand' }, brandMark(), 'DataBall'),
      h('nav', { class: 'mode-nav', 'aria-label': 'Secciones' }, modeButtons),
      themeToggle(),
    ),
  ),
  h('section', { class: 'selector', 'aria-label': 'Elegir liga y partido' }, h('div', { class: 'wrap selector__inner' }, leagueSlot, formSlot)),
  h('div', { class: 'wrap layout' }, panel, homeSlot),
  h(
    'footer',
    { class: 'site-footer' },
    h('p', { class: 'wrap' }, 'Probabilidades estimadas a partir de datos históricos. No son consejo de apuestas. Juega con responsabilidad (+18).'),
  ),
);

/* --------------------------------- Estado -------------------------------- */

let leagues: LeagueInfo[] = [];
let analysisIndex = new Map<string, AnalysisInfo>();
let selector: LeagueSelector | null = null;
let mode: Mode = 'pronosticos';
/** Estado del modo «Datos»; null hasta que se abre por primera vez. */
let analysisState: AnalysisState | null = null;
let analysisTab: string | null = null;
const analysisContext = (): AnalysisContext => ({ leagues, index: analysisIndex });
/** Partido abierto en cada liga nacional o competición europea; se conserva al ir a «Datos» y volver. */
let shown: { leagueId: string; choice: FixtureChoice } | { leagueId: string; cross: CrossRequest } | null = null;
let currentLeagueId: string | null = null;
let defaultLeagueId: string | null = null;
let bundle: LeagueBundle | null = null;
let form: MatchForm | null = null;
let loadToken = 0;
let cross: CrossPanel | null = null;
const viewState = defaultViewState();
/** Caché de predicciones por liga + fixture (id, fecha, árbitro). */
const predCache = new Map<string, Prediction>();

const leagueById = (id: string | null) => leagues.find((l) => l.id === id);

/* ------------------------------- Dirección ------------------------------ */

/**
 * Refleja lo que se ve en la dirección y en el título. Solo se llama tras una acción del usuario:
 * al cargar o al ir atrás se aplica la dirección, no se escribe.
 */
function writeUrl(how: 'push' | 'replace'): void {
  const r: Partial<Route> = { mode, league: currentLeagueId };
  if (mode === 'datos') r.tab = analysisState?.tab ?? null;
  else if (shown && shown.leagueId === currentLeagueId) {
    if ('cross' in shown) {
      const { home, away, date } = shown.cross;
      Object.assign(r, { home: home.team, homeLeague: home.leagueId, away: away.team, awayLeague: away.leagueId, date });
    } else {
      const { home, away, date, referee } = shown.choice.fixture;
      Object.assign(r, { home, away, date: date.slice(0, 10), referee });
    }
    if (viewState.tab !== 'resumen') r.tab = viewState.tab;
  }
  const url = `${location.pathname}${buildSearch(r)}`;
  if (url !== `${location.pathname}${location.search}`) history[how === 'push' ? 'pushState' : 'replaceState'](null, '', url);
}

function setTitle(what?: string): void {
  document.title = what ? `${what} | DataBall` : 'DataBall: pronósticos y datos de fútbol';
}

/** Deja el estado como dice la dirección; después hay que pintar con selectLeague. */
function applyRoute(r: Route): string | null {
  mode = r.mode;
  syncMode();
  const info = leagueById(r.league);
  const id = info && (info.matchCount > 0 || isEuropean(info)) ? info.id : defaultLeagueId;
  shown = null;
  if (mode === 'datos') {
    analysisTab = r.tab;
    return id;
  }
  viewState.tab = isTab(r.tab) ? r.tab : 'resumen';
  if (!id || id !== r.league || !r.home || !r.away) return id;
  const date = r.date ?? todayLocal();
  if (info && isEuropean(info)) {
    if (r.homeLeague && r.awayLeague) {
      shown = { leagueId: id, cross: { home: { leagueId: r.homeLeague, team: r.home }, away: { leagueId: r.awayLeague, team: r.away }, date, referee: null, fixtureId: null, round: null, manual: true } };
    }
  } else shown = { leagueId: id, choice: { fixture: manualFixture(r.home, r.away, date, r.referee), manual: true } };
  return id;
}

window.addEventListener('popstate', () => {
  const id = applyRoute(parseRoute(location.search));
  if (!id) return;
  selector?.setValue(id);
  void selectLeague(id);
});

/* ------------------------------ Pronósticos ------------------------------ */

/** Tras elegir partido, lleva la vista al resultado (en móvil queda bajo la selección). */
function revealPanel(): void {
  panel.querySelector<HTMLElement>('.match-head__title')?.focus({ preventScroll: true });
  const top = panel.getBoundingClientRect().top;
  if (top < 0 || top > window.innerHeight * 0.5) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getPrediction(leagueId: string, b: LeagueBundle, f: Fixture): Prediction {
  const key = `${leagueId}|${f.id}|${f.date}|${f.home}|${f.away}|${f.referee ?? ''}`;
  let p = predCache.get(key);
  if (!p) {
    p = predict(b.data, f, { styles: b.styles });
    predCache.set(key, p);
  }
  return p;
}

function renderHome(): void {
  if (!bundle || !currentLeagueId) return;
  const [b, id] = [bundle, currentLeagueId];
  replaceChildren(
    homeSlot,
    leagueHome({
      name: leagueById(id)?.name ?? '',
      data: b.data,
      selectedId: shown && 'choice' in shown ? shown.choice.fixture.id : null,
      predictFor: (f) => {
        try {
          return getPrediction(id, b, f);
        } catch {
          return null;
        }
      },
      onPick: openFixture,
    }),
  );
}

/** El usuario elige un partido (de la lista o con el formulario). */
function openFixture(choice: FixtureChoice): void {
  showFixture(choice);
  writeUrl('push');
  revealPanel();
}

function showFixture(choice: FixtureChoice): void {
  if (!bundle || !currentLeagueId) return;
  const f = choice.fixture;
  shown = { leagueId: currentLeagueId, choice };
  form?.show(f);
  homeSlot.querySelectorAll<HTMLElement>('[data-fixture-id]').forEach((b) => b.setAttribute('aria-current', b.dataset.fixtureId === f.id ? 'true' : 'false'));
  let pred: Prediction;
  try {
    pred = getPrediction(currentLeagueId, bundle, f);
  } catch (err) {
    console.error(err);
    replaceChildren(panel, status('No se pudo calcular el pronóstico para este partido.', 'error'));
    return;
  }
  setTitle(`${f.home} – ${f.away}`);
  replaceChildren(
    panel,
    matchView({
      choice,
      pred,
      rates: leagueRates(bundle.data, bundle.data, f.date.slice(0, 10)),
      homeStyles: bundle.styles,
      awayStyles: bundle.styles,
      leagueName: leagueById(currentLeagueId)?.name ?? '',
      homeLeagueId: currentLeagueId,
      awayLeagueId: currentLeagueId,
      analysis: analysisContext(),
      state: viewState,
      onTab: () => writeUrl('replace'),
    }),
  );
}

/** Partido pedido en la dirección: se comprueba que los equipos existan y se completa con el calendario. */
function restoreFixture(b: LeagueBundle, choice: FixtureChoice): void {
  const f = choice.fixture;
  const teams = currentTeams(b.data);
  if (!teams.includes(f.home) || !teams.includes(f.away) || f.home === f.away) {
    shown = null;
    return;
  }
  const listed = upcoming(b.data).find((x) => x.home === f.home && x.away === f.away && x.date.slice(0, 10) === f.date.slice(0, 10));
  showFixture(listed && !f.referee ? { fixture: listed, manual: false } : choice);
}

/* ------------------------------ Modo europeo ------------------------------ */

async function showCross(compId: string, req: CrossRequest): Promise<void> {
  const token = loadToken;
  shown = { leagueId: compId, cross: req };
  replaceChildren(panel, status('Calculando el cruce…'));
  let hb: LeagueBundle;
  let ab: LeagueBundle;
  try {
    [hb, ab] = await Promise.all([loadLeague(req.home.leagueId), loadLeague(req.away.leagueId)]);
  } catch (err) {
    if (token === loadToken) replaceChildren(panel, status(err instanceof Error ? err.message : 'No se pudieron cargar las ligas del cruce.', 'error'));
    return;
  }
  if (token !== loadToken) return;
  // Una dirección escrita a mano puede traer un equipo que no existe: sin datos no hay pronóstico
  const unknown = [currentTeams(hb.data).includes(req.home.team) ? null : req.home.team, currentTeams(ab.data).includes(req.away.team) ? null : req.away.team].filter(Boolean);
  if (unknown.length) {
    shown = null;
    replaceChildren(panel, status(`No encontramos ${unknown.map((t) => `«${t}»`).join(' ni ')} en su liga. Elige los equipos arriba.`, 'error'));
    return;
  }
  const key = `cross|${compId}|${req.home.leagueId}|${req.home.team}|${req.away.leagueId}|${req.away.team}|${req.date}|${req.referee ?? ''}`;
  let pred = predCache.get(key);
  if (!pred) {
    try {
      pred = predictCross(
        { data: hb.data, team: req.home.team, styles: hb.styles },
        { data: ab.data, team: req.away.team, styles: ab.styles },
        { date: req.date, referee: req.referee },
      );
      predCache.set(key, pred);
    } catch (err) {
      console.error(err);
      replaceChildren(panel, status('No se pudo calcular el pronóstico para este cruce.', 'error'));
      return;
    }
  }
  setTitle(`${req.home.team} – ${req.away.team}`);
  replaceChildren(
    panel,
    matchView({
      choice: { fixture: { id: key, date: req.date, home: req.home.team, away: req.away.team, referee: req.referee, round: req.round }, manual: req.manual },
      pred,
      rates: leagueRates(hb.data, ab.data, req.date.slice(0, 10)),
      leagueName: leagueById(compId)?.name ?? 'Competición europea',
      homeStyles: hb.styles,
      awayStyles: ab.styles,
      homeOrigin: leagueOriginLabel(leagueById(req.home.leagueId)),
      awayOrigin: leagueOriginLabel(leagueById(req.away.leagueId)),
      homeLeagueId: req.home.leagueId,
      awayLeagueId: req.away.leagueId,
      analysis: analysisContext(),
      cross: true,
      state: viewState,
      onTab: () => writeUrl('replace'),
    }),
  );
}

async function selectEuropean(comp: LeagueInfo): Promise<void> {
  const own = crossPanel({
    competition: comp,
    leagues,
    onAnalyze: (req) =>
      void showCross(comp.id, req).then(() => {
        writeUrl('push');
        revealPanel();
      }),
  });
  cross = own;
  replaceChildren(formSlot, own.el);
  replaceChildren(panel);
  replaceChildren(homeSlot, h('section', { class: 'sheet' }, h('header', { class: 'sheet__head' }, h('h2', { class: 'title' }, comp.name), h('p', { class: 'hint' }, own.intro))));
  if (!shown || shown.leagueId !== comp.id || !('cross' in shown)) return;
  const req = shown.cross;
  own.setDate(req.date);
  await Promise.all([own.setSide('home', req.home), own.setSide('away', req.away)]);
  if (cross === own) await showCross(comp.id, req);
}

/* --------------------------- Análisis de datos --------------------------- */

async function showAnalysis(info: LeagueInfo, token: number): Promise<void> {
  replaceChildren(formSlot);
  setTitle(`Datos de ${info.name}`);
  if (!analysisState) replaceChildren(panel, status('Cargando análisis de datos…'));
  let view: typeof import('./ui/analysis/view');
  try {
    view = await import('./ui/analysis/view');
  } catch {
    if (token === loadToken) replaceChildren(panel, status('No se pudo cargar el análisis. Recarga la página para intentarlo de nuevo.', 'error'));
    return;
  }
  if (token !== loadToken) return;
  analysisState ??= view.defaultAnalysis();
  if (view.isAnalysisTab(analysisTab)) analysisState.tab = analysisTab;
  analysisTab = null;
  if (stateLeagueId !== info.id) {
    view.forgetLeague(analysisState);
    if (stateLeagueId) analysisState.scope = 'liga';
    stateLeagueId = info.id;
  }
  replaceChildren(homeSlot, view.coverageCard(analysisContext(), info.id, pickLeague));
  await view.renderAnalysis(panel, info, analysisContext(), analysisState, () => token === loadToken, openForecast, () => writeUrl('replace'));
}
/** Liga a la que pertenece lo elegido en `analysisState`. */
let stateLeagueId: string | null = null;

/** Cambia de liga desde fuera del desplegable. */
function pickLeague(id: string): void {
  selector?.setValue(id);
  changeLeague(id);
  window.scrollTo({ top: 0 });
}

/** Del comparador al pronóstico de ese mismo cruce. */
function openForecast(r: ForecastRequest): void {
  shown = { leagueId: r.leagueId, choice: { fixture: manualFixture(r.home, r.away, todayLocal(), null), manual: true } };
  currentLeagueId = r.leagueId;
  selector?.setValue(r.leagueId);
  setMode('pronosticos');
  window.scrollTo({ top: 0 });
}

function syncMode(): void {
  for (const b of modeButtons) {
    if (b.dataset.mode === mode) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}

function setMode(next: Mode): void {
  if (next === mode) return;
  mode = next;
  syncMode();
  if (!currentLeagueId) return;
  void selectLeague(currentLeagueId);
  writeUrl('push');
}

/* ------------------------------ Selección ------------------------------ */

function changeLeague(id: string): void {
  shown = null;
  void selectLeague(id);
  writeUrl('push');
}

async function selectLeague(id: string): Promise<void> {
  const token = ++loadToken;
  currentLeagueId = id;
  bundle = null;
  cross = null;
  form = null;
  store.set(LEAGUE_KEY, id);
  const info = leagueById(id);
  if (!info) return;
  if (mode === 'datos') return showAnalysis(info, token);
  setTitle(info.name);
  if (isEuropean(info)) return selectEuropean(info);
  replaceChildren(panel);
  replaceChildren(homeSlot, status('Cargando datos de la liga…'));
  try {
    const b = await loadLeague(id);
    if (token !== loadToken) return;
    bundle = b;
    form = matchForm(b.data, openFixture);
    replaceChildren(formSlot, form.el);
    if (shown?.leagueId === id && 'choice' in shown) restoreFixture(b, shown.choice);
    renderHome();
  } catch (err) {
    if (token !== loadToken) return;
    replaceChildren(homeSlot, status(err instanceof Error ? err.message : 'Error al cargar la liga.', 'error'));
  }
}

async function start(): Promise<void> {
  replaceChildren(homeSlot, status('Cargando ligas…'));
  installShirtDefs();
  // La liga más probable se pide ya, sin esperar a la lista de ligas (loadLeague la guarda)
  const asked = parseRoute(location.search);
  const guess = asked.league ?? store.get(LEAGUE_KEY) ?? 'esp-1';
  if (asked.mode === 'pronosticos' && !guess.startsWith('uefa-')) loadLeague(guess).catch(() => undefined);
  try {
    [leagues, analysisIndex] = await Promise.all([loadLeagues(), loadAnalysisIndex(), loadKits()]);
  } catch (err) {
    replaceChildren(homeSlot, status(err instanceof Error ? err.message : 'Error al cargar las ligas.', 'error'));
    return;
  }
  const valid = (id: string | null) => leagues.some((l) => l.id === id && (l.matchCount > 0 || isEuropean(l)));
  const saved = store.get(LEAGUE_KEY);
  defaultLeagueId = valid(saved) ? saved : valid('esp-1') ? 'esp-1' : (leagues.find((l) => l.matchCount > 0)?.id ?? null);
  const initial = applyRoute(parseRoute(location.search));
  selector = leagueSelector(leagues, initial, analysisIndex, changeLeague);
  replaceChildren(leagueSlot, selector.el);
  if (initial) void selectLeague(initial);
  else replaceChildren(homeSlot, status('No hay ligas con datos todavía.'));
}

syncMode();
void start();
