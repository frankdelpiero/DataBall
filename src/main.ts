import './styles/app.css';
import './styles/analysis.css';
import type { AnalysisInfo, Fixture, LeagueInfo, Prediction } from './types';
import { predict, predictCross } from './model/index';
import { h, replaceChildren, status, store } from './ui/dom';
import { loadAnalysisIndex, loadLeague, loadLeagues, type LeagueBundle } from './ui/data';
import { initTheme, themeToggle } from './ui/theme';
import { isEuropean, leagueSelector, type LeagueSelector } from './ui/leagueSelector';
import { averagesCard, manualForm, upcomingList, type FixtureChoice } from './ui/leaguePanel';
import { crossFixtureList, crossPanel, domesticLeagues, leagueOriginLabel, matchParticipant, resolveTeam, type CrossPanel, type CrossRequest } from './ui/crossPanel';
import { installShirtDefs, loadKits } from './ui/kits';
import { defaultViewState, matchView } from './ui/matchView';
import { coverageCard, defaultAnalysis, forgetLeague, renderAnalysis, type AnalysisContext, type ForecastRequest } from './ui/analysis/view';
import { todayLocal } from './ui/format';

const LEAGUE_KEY = 'ap.league';
const MODE_KEY = 'ap.mode';

/** Pronósticos (modelo) o análisis de datos (estadísticas de la temporada). */
type Mode = 'pronosticos' | 'analisis';
const MODES: [Mode, string][] = [
  ['pronosticos', 'Pronósticos'],
  ['analisis', 'Análisis de datos'],
];

initTheme();

const app = document.getElementById('app')!;
const brandMark = (() => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('class', 'brand__mark');
  svg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(ns, 'defs');
  const grad = document.createElementNS(ns, 'linearGradient');
  grad.setAttribute('id', 'brand-grad');
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '1');
  grad.setAttribute('y2', '1');
  const s1 = document.createElementNS(ns, 'stop');
  s1.setAttribute('offset', '0%');
  s1.setAttribute('stop-color', '#2563EB');
  const s2 = document.createElementNS(ns, 'stop');
  s2.setAttribute('offset', '100%');
  s2.setAttribute('stop-color', '#0B1A45');
  grad.append(s1, s2);
  defs.append(grad);
  const rect = document.createElementNS(ns, 'rect');
  rect.setAttribute('width', '32');
  rect.setAttribute('height', '32');
  rect.setAttribute('rx', '9');
  rect.setAttribute('fill', 'url(#brand-grad)');
  // Balón con lupa: el balón es la lente y el mango sale por la esquina
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '14');
  circle.setAttribute('cy', '14');
  circle.setAttribute('r', '8.5');
  circle.setAttribute('fill', 'none');
  circle.setAttribute('stroke', '#fff');
  circle.setAttribute('stroke-width', '2.2');
  const pent = document.createElementNS(ns, 'path');
  pent.setAttribute('d', 'M14 9.6l3.6 2.6-1.4 4.2h-4.4l-1.4-4.2z');
  pent.setAttribute('fill', '#FFFFFF');
  const handle = document.createElementNS(ns, 'path');
  handle.setAttribute('d', 'M20.4 20.4l6 6');
  handle.setAttribute('stroke', '#fff');
  handle.setAttribute('stroke-width', '3.4');
  handle.setAttribute('stroke-linecap', 'round');
  svg.append(defs, rect, circle, pent, handle);
  return svg;
})();

const modeButtons = MODES.map(([key, label]) => h('button', { type: 'button', 'data-mode': key, onclick: () => setMode(key) }, label));
const leagueSlot = h('div');
const leagueContent = h('div', { class: 'stack', style: 'gap:16px' });
const panel = h('main', { class: 'panel', id: 'analisis' });

replaceChildren(
  app,
  h(
    'header',
    { class: 'site-header' },
    h(
      'div',
      { class: 'site-header__inner' },
      h('h1', { class: 'brand' }, brandMark, h('span', null, 'Data', h('span', { class: 'brand__accent' }, 'Ball'))),
      h('nav', { class: 'mode-nav', 'aria-label': 'Modo' }, modeButtons),
      themeToggle(),
    ),
  ),
  h('div', { class: 'layout' }, h('aside', { class: 'sidebar', 'aria-label': 'Ligas y partidos' }, leagueSlot, leagueContent), panel),
  h(
    'footer',
    { class: 'site-footer' },
    h(
      'div',
      { class: 'site-footer__inner' },
      'Probabilidades estimadas a partir de datos históricos. No son consejo de apuestas. Juega con responsabilidad (+18).',
    ),
  ),
);

/* --------------------------------- Estado -------------------------------- */

let leagues: LeagueInfo[] = [];
let analysisIndex = new Map<string, AnalysisInfo>();
let selector: LeagueSelector | null = null;
let mode: Mode = store.get(MODE_KEY) === 'analisis' ? 'analisis' : 'pronosticos';
const analysisState = defaultAnalysis();
const analysisContext = (): AnalysisContext => ({ leagues, index: analysisIndex });
/** Último partido visto en la liga, para recuperarlo al volver del análisis. */
let lastChoice: { leagueId: string; choice: FixtureChoice } | null = null;
let currentLeagueId: string | null = null;
let bundle: LeagueBundle | null = null;
let selectedFixtureId: string | null = null;
let loadToken = 0;
/** Panel del cruce europeo activo (si la competición elegida es UEFA). */
let cross: CrossPanel | null = null;
const viewState = defaultViewState();
/** Caché de predicciones por liga + fixture (id, fecha, árbitro). */
const predCache = new Map<string, Prediction>();

function placeholder(title: string, text: string): HTMLElement {
  return h('div', { class: 'card placeholder' }, h('h2', null, title), h('p', { style: 'margin:0' }, text));
}

function leagueById(id: string): LeagueInfo | undefined {
  return leagues.find((l) => l.id === id);
}

function markSelected(): void {
  leagueContent.querySelectorAll<HTMLElement>('[data-fixture-id]').forEach((b) => {
    b.setAttribute('aria-current', b.dataset.fixtureId === selectedFixtureId ? 'true' : 'false');
  });
}

function revealPanel(): void {
  // En móvil, llevar la vista al análisis.
  if (window.matchMedia('(max-width: 899px)').matches) {
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  panel.querySelector<HTMLElement>('.match-head__teams')?.focus({ preventScroll: true });
}

function getPrediction(leagueId: string, b: LeagueBundle, choice: FixtureChoice): Prediction {
  const f = choice.fixture;
  const key = `${leagueId}|${f.id}|${f.date}|${f.home}|${f.away}|${f.referee ?? ''}`;
  let p = predCache.get(key);
  if (!p) {
    p = predict(b.data, f, { styles: b.styles });
    predCache.set(key, p);
  }
  return p;
}

function showFixture(choice: FixtureChoice): void {
  if (!bundle || !currentLeagueId) return;
  selectedFixtureId = choice.fixture.id;
  lastChoice = { leagueId: currentLeagueId, choice };
  markSelected();
  let pred: Prediction;
  try {
    pred = getPrediction(currentLeagueId, bundle, choice);
  } catch (err) {
    console.error(err);
    replaceChildren(panel, status('No se pudo calcular el pronóstico para este partido.', 'error'));
    return;
  }
  const league = leagueById(currentLeagueId);
  replaceChildren(
    panel,
    matchView({
      choice,
      pred,
      homeStyles: bundle.styles,
      awayStyles: bundle.styles,
      leagueName: league?.name ?? '',
      homeLeagueId: currentLeagueId,
      awayLeagueId: currentLeagueId,
      analysis: analysisContext(),
      state: viewState,
    }),
  );
  revealPanel();
}

function renderLeagueContent(): void {
  if (!bundle) return;
  replaceChildren(
    leagueContent,
    upcomingList(bundle.data, selectedFixtureId, showFixture),
    manualForm(bundle.data, showFixture),
    averagesCard(bundle.data),
  );
}

/* ------------------------------ Modo europeo ------------------------------ */

async function showCross(compId: string, req: CrossRequest): Promise<void> {
  const token = loadToken;
  const comp = leagueById(compId);
  replaceChildren(panel, status('Calculando el cruce…'));
  let hb: LeagueBundle;
  let ab: LeagueBundle;
  try {
    [hb, ab] = await Promise.all([loadLeague(req.home.leagueId), loadLeague(req.away.leagueId)]);
  } catch (err) {
    if (token !== loadToken) return;
    replaceChildren(panel, status(err instanceof Error ? err.message : 'No se pudieron cargar las ligas del cruce.', 'error'));
    return;
  }
  if (token !== loadToken) return;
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
  const fixture: Fixture = {
    id: req.fixtureId ?? `cross|${req.home.leagueId}|${req.home.team}|${req.away.leagueId}|${req.away.team}|${req.date}`,
    date: req.date,
    home: req.home.team,
    away: req.away.team,
    referee: req.referee,
    round: req.round,
  };
  replaceChildren(
    panel,
    matchView({
      choice: { fixture, manual: req.manual },
      pred,
      leagueName: comp?.name ?? 'Competición europea',
      homeStyles: hb.styles,
      awayStyles: ab.styles,
      homeOrigin: leagueOriginLabel(leagueById(req.home.leagueId)),
      awayOrigin: leagueOriginLabel(leagueById(req.away.leagueId)),
      homeLeagueId: req.home.leagueId,
      awayLeagueId: req.away.leagueId,
      analysis: analysisContext(),
      cross: true,
      state: viewState,
    }),
  );
  revealPanel();
}

async function pickEuropeanFixture(compId: string, f: Fixture): Promise<void> {
  if (!cross) return;
  const token = loadToken;
  const panelRef = cross;
  selectedFixtureId = f.id;
  markSelected();
  panelRef.showWarning(null);
  replaceChildren(panel, status('Buscando los equipos en sus ligas…'));
  const domestic = domesticLeagues(leagues);
  const find = (name: string) => {
    const p = matchParticipant(compId, name);
    return p ? Promise.resolve(p) : resolveTeam(name, domestic);
  };
  const [home, away] = await Promise.all([find(f.home), find(f.away)]);
  if (token !== loadToken || panelRef !== cross) return;
  const date = f.date.slice(0, 10);
  panelRef.setDate(date);
  await Promise.all([panelRef.setSide('home', home), panelRef.setSide('away', away)]);
  if (token !== loadToken) return;
  if (!home || !away) {
    const missing = [!home ? f.home : null, !away ? f.away : null].filter(Boolean).join(' y ');
    panelRef.showWarning(`No se encontró ${missing} en las ligas domésticas disponibles. Elige la liga y el equipo a mano y pulsa «Analizar cruce».`);
    replaceChildren(panel, placeholder('Completa el cruce', 'Selecciona a mano los equipos que faltan en el panel lateral.'));
    return;
  }
  await showCross(compId, { home, away, date, referee: f.referee, fixtureId: f.id, round: f.round, manual: false });
}

async function selectEuropean(comp: LeagueInfo, token: number): Promise<void> {
  cross = crossPanel({
    competition: comp,
    leagues,
    onAnalyze: (req) => {
      selectedFixtureId = null;
      markSelected();
      cross?.showWarning(null);
      void showCross(comp.id, req);
    },
  });
  replaceChildren(leagueContent, cross.el);
  replaceChildren(
    panel,
    placeholder(comp.name, 'Elige la liga y el equipo de cada lado y pulsa «Analizar cruce» para ver el análisis del enfrentamiento.'),
  );
  // Si la competición tiene datos propios (con clave de API), mostrar sus próximos partidos.
  if (comp.matchCount > 0 || comp.fixtureCount > 0) {
    try {
      const b = await loadLeague(comp.id);
      if (token !== loadToken) return;
      leagueContent.append(crossFixtureList(b.data.fixtures, selectedFixtureId, (f) => void pickEuropeanFixture(comp.id, f)));
    } catch {
      /* sin datos de la competición: solo cruce manual */
    }
  }
}

/* --------------------------- Análisis de datos --------------------------- */

function showAnalysis(info: LeagueInfo, token: number): void {
  replaceChildren(leagueContent, coverageCard(analysisContext(), info.id, pickLeague));
  void renderAnalysis(panel, info, analysisContext(), analysisState, () => token === loadToken, openForecast);
}

/** Cambia de liga desde fuera del desplegable. */
function pickLeague(id: string): void {
  selector?.setValue(id);
  void changeLeague(id);
}

/** Del comparador al pronóstico de ese mismo cruce. */
function openForecast(r: ForecastRequest): void {
  const date = todayLocal();
  const fixture: Fixture = { id: `manual|${r.home}|${r.away}|${date}|`, date, home: r.home, away: r.away, referee: null, round: null };
  lastChoice = { leagueId: r.leagueId, choice: { fixture, manual: true } };
  currentLeagueId = r.leagueId;
  selector?.setValue(r.leagueId);
  setMode('pronosticos');
  window.scrollTo({ top: 0 });
}

function syncMode(): void {
  for (const b of modeButtons) b.setAttribute('aria-pressed', b.dataset.mode === mode ? 'true' : 'false');
}

function setMode(next: Mode): void {
  if (next === mode) return;
  mode = next;
  store.set(MODE_KEY, next);
  syncMode();
  if (currentLeagueId) void selectLeague(currentLeagueId);
}

/* ------------------------------ Selección ------------------------------ */

async function changeLeague(id: string): Promise<void> {
  lastChoice = null;
  forgetLeague(analysisState);
  analysisState.scope = 'liga';
  await selectLeague(id);
}

async function selectLeague(id: string): Promise<void> {
  const token = ++loadToken;
  currentLeagueId = id;
  bundle = null;
  cross = null;
  selectedFixtureId = null;
  store.set(LEAGUE_KEY, id);
  const info = leagueById(id);
  if (info && mode === 'analisis') {
    showAnalysis(info, token);
    return;
  }
  if (info && isEuropean(info)) {
    await selectEuropean(info, token);
    return;
  }
  replaceChildren(leagueContent, status('Cargando datos de la liga…'));
  replaceChildren(panel, placeholder('Elige un partido', 'Selecciona un partido próximo o crea un enfrentamiento para ver el análisis.'));
  try {
    const b = await loadLeague(id);
    if (token !== loadToken) return;
    bundle = b;
    renderLeagueContent();
    if (lastChoice?.leagueId === id) showFixture(lastChoice.choice);
  } catch (err) {
    if (token !== loadToken) return;
    replaceChildren(leagueContent, status(err instanceof Error ? err.message : 'Error al cargar la liga.', 'error'));
  }
}

async function start(): Promise<void> {
  replaceChildren(leagueSlot, status('Cargando ligas…'));
  replaceChildren(panel, placeholder('DataBall', 'Elige una liga para empezar.'));
  installShirtDefs();
  try {
    [leagues, analysisIndex] = await Promise.all([loadLeagues(), loadAnalysisIndex(), loadKits()]);
  } catch (err) {
    replaceChildren(leagueSlot, status(err instanceof Error ? err.message : 'Error al cargar las ligas.', 'error'));
    return;
  }
  const saved = store.get(LEAGUE_KEY);
  const valid = (id: string | null) => !!id && leagues.some((l) => l.id === id && (l.matchCount > 0 || isEuropean(l)));
  const initial = valid(saved) ? saved : valid('esp-1') ? 'esp-1' : (leagues.find((l) => l.matchCount > 0)?.id ?? null);
  selector = leagueSelector(leagues, initial, analysisIndex, (id) => void changeLeague(id));
  replaceChildren(leagueSlot, selector.el);
  if (initial) void selectLeague(initial);
  else replaceChildren(leagueContent, status('No hay ligas con datos todavía.'));
}

syncMode();
void start();
