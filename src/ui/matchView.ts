/** Vista de partido: marcador + pestañas accesibles. */
import type { MarketLine, Prediction, StyleCard, StyleFile } from '../types';
import { CARD_LINES, CORNER_LINES } from '../types';
import { append, extLink, h, nextId, replaceChildren, status } from './dom';
import { fmtDate, line, num2, pct } from './format';
import { RECOMMEND_LINES, THRESHOLDS } from '../model/recommend';
import type { LeagueRates } from '../model';
import { block, board, figures, highlightedLine, historyTable, likelySide, lineSelect, linesTable, probRow, sideRows, splitsSection, type SplitMode, type Tint } from './components';
import type { FixtureChoice } from './leaguePanel';
import { setMatchColors } from './teamColors';
import type { CompareState } from './analysis/compare';
import type { AnalysisContext, StyleFact } from './analysis/view';

const TABS = [
  ['resumen', 'Resumen'],
  ['goles', 'Goles'],
  ['corners', 'Córners'],
  ['tarjetas', 'Tarjetas'],
  ['estilo', 'Estilo'],
  ['analisis', 'Análisis'],
] as const;
export type TabKey = (typeof TABS)[number][0];
export const isTab = (v: string | null): v is TabKey => TABS.some(([k]) => k === v);

/** Estado de la vista que se conserva al cambiar de partido. */
export interface ViewState {
  tab: TabKey;
  cornerLine: number;
  cardLine: number;
  splitMode: SplitMode;
  /** Se rellena al abrir «Análisis» por primera vez. */
  compare: CompareState | null;
}

export function defaultViewState(): ViewState {
  return { tab: 'resumen', cornerLine: 9.5, cardLine: 4.5, splitMode: 'venue', compare: null };
}

const RELIABILITY: Record<Prediction['reliability'], [string, string]> = {
  alta: ['Fiabilidad alta', 'Los dos equipos han jugado al menos 10 partidos en su campo o fuera esta temporada.'],
  media: ['Fiabilidad media', 'Los dos equipos han jugado al menos 5 partidos en su campo o fuera esta temporada.'],
  baja: ['Fiabilidad baja', 'Alguno de los equipos ha jugado muy pocos partidos en su campo o fuera: tómalo con cautela.'],
};

function findLine(lines: MarketLine[] | null, l: number): MarketLine | undefined {
  return lines?.find((m) => Math.abs(m.line - l) < 1e-9);
}

export interface MatchViewContext {
  choice: FixtureChoice;
  pred: Prediction;
  /** Frecuencia de cada línea en la liga, para comparar la línea destacada. */
  rates: LeagueRates;
  /** Liga o competición mostrada en la cabecera. */
  leagueName: string;
  /** Fichas de estilo de la liga de cada equipo (en liga doméstica, la misma). */
  homeStyles: StyleFile | null;
  awayStyles: StyleFile | null;
  /** Liga de origen bajo cada equipo (solo cruces europeos). */
  homeOrigin?: string | null;
  awayOrigin?: string | null;
  /** Liga nacional de cada equipo: de ahí sale el análisis de datos. */
  homeLeagueId: string;
  awayLeagueId: string;
  analysis: AnalysisContext;
  /** Cruce entre ligas (modo europeo). */
  cross?: boolean;
  state: ViewState;
  onTab: () => void;
}

/** Barra dividida 1X2 con los colores de cada equipo. */
function resultBar(pred: Prediction): HTMLElement {
  const parts: [string, number, string][] = [
    ['a', pred.pHome, `Gana ${pred.home}`],
    ['x', pred.pDraw, 'Empate'],
    ['b', pred.pAway, `Gana ${pred.away}`],
  ];
  return h(
    'div',
    { class: 'result' },
    h('div', { class: 'result__bar', 'aria-hidden': 'true' }, parts.map(([k, p]) => h('i', { class: `is-${k}`, style: `flex-grow:${(p * 100).toFixed(2)}` }))),
    h('dl', { class: 'result__legend' }, parts.map(([, p, label]) => h('div', null, h('dt', null, label), h('dd', null, pct(p))))),
  );
}

function matchHead(ctx: MatchViewContext): HTMLElement {
  const { choice, pred } = ctx;
  const f = choice.fixture;
  const [level, why] = RELIABILITY[pred.reliability];
  return h(
    'header',
    { class: 'match-head' },
    h('h2', { class: 'match-head__title sr-only', tabindex: -1 }, `${pred.home} contra ${pred.away}`),
    h(
      'div',
      { class: 'match-head__meta' },
      h('p', null, h('strong', null, ctx.leagueName), h('span', null, fmtDate(f.date, !choice.manual))),
      h('p', null, f.referee ? h('span', null, `Árbitro: ${f.referee}`) : null, h('span', { class: pred.reliability === 'baja' ? 'is-warning' : '', title: why }, level)),
    ),
    board({
      home: pred.home,
      away: pred.away,
      homeOrigin: ctx.homeOrigin,
      awayOrigin: ctx.awayOrigin,
      values: [num2(pred.lambdaHome), num2(pred.lambdaAway)],
      label: 'Goles esperados',
    }),
    resultBar(pred),
    ctx.cross ? h('p', { class: 'hint' }, 'Estimado con los datos de la liga nacional de cada equipo, ajustados por el nivel de cada liga.') : null,
  );
}

export function matchView(ctx: MatchViewContext): HTMLElement {
  const { pred, state } = ctx;
  const base = nextId('mv');
  setMatchColors(pred.home, pred.away);

  const tablist = h('div', { class: 'tablist tablist--match', role: 'tablist', 'aria-label': 'Secciones del pronóstico' });
  const panel = h('div', { class: 'tabpanel', role: 'tabpanel', tabindex: 0, id: `${base}-panel` });
  const tabButtons = TABS.map(([key, label]) =>
    h('button', { type: 'button', class: 'tab', role: 'tab', id: `${base}-tab-${key}`, 'aria-controls': `${base}-panel` }, label),
  );

  function renderPanel(): void {
    tabButtons.forEach((b, i) => {
      const selected = TABS[i][0] === state.tab;
      b.setAttribute('aria-selected', selected ? 'true' : 'false');
      b.tabIndex = selected ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', `${base}-tab-${state.tab}`);
    let content: HTMLElement[];
    switch (state.tab) {
      case 'resumen':
        content = summaryTab(pred, state);
        break;
      case 'goles':
        content = goalsTab(pred, ctx.rates);
        break;
      case 'corners':
        content = cornersTab(pred, ctx.rates, state, renderPanel);
        break;
      case 'tarjetas':
        content = cardsTab(pred, ctx.rates, state, renderPanel);
        break;
      case 'estilo':
        content = styleTab(ctx);
        break;
      case 'analisis':
        // Ya incluye su propia tabla de casa y fuera: no necesita la de medias
        replaceChildren(panel, analysisTab(ctx));
        return;
    }
    replaceChildren(
      panel,
      content,
      splitsSection(pred, state.splitMode, (m) => {
        state.splitMode = m;
        renderPanel();
        panel.querySelector<HTMLButtonElement>('.segmented button[aria-pressed="true"]')?.focus();
      }),
    );
  }

  function select(i: number, focus: boolean): void {
    state.tab = TABS[i][0];
    renderPanel();
    ctx.onTab();
    if (focus) tabButtons[i].focus();
  }

  tabButtons.forEach((b, i) => {
    b.addEventListener('click', () => select(i, false));
    b.addEventListener('keydown', (ev) => {
      const n = TABS.length;
      const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[ev.key];
      if (next === undefined) return;
      ev.preventDefault();
      select(next, true);
    });
  });
  append(tablist, tabButtons);
  renderPanel();

  return h('article', { class: 'sheet', 'aria-label': `Pronóstico de ${pred.home} contra ${pred.away}` }, matchHead(ctx), tablist, panel, referenceLinks());
}

/* ------------------------------- Pestañas ------------------------------- */

function summaryTab(pred: Prediction, state: ViewState): HTMLElement[] {
  // Cada fila muestra el lado más probable de la línea: «Más de» o «Menos de».
  const row = (lines: MarketLine[] | null, l: number, unit: string, tint: Tint = 'dato') => {
    const m = findLine(lines, l);
    if (!m) return null;
    const s = likelySide(m);
    return probRow(`${s.label} ${line(l)} ${unit}`, s.p, tint);
  };
  const missing = [pred.corners ? null : 'córners', pred.cards ? null : 'tarjetas'].filter(Boolean).join(' ni ');
  const top = pred.topScores.slice(0, 6);
  return [
    h(
      'div',
      { class: 'cols cols--wide-first' },
      block(
        'Lo más probable',
        h(
          'div',
          { class: 'probs' },
          row(pred.goals, 2.5, 'goles'),
          probRow(pred.pBtts >= 0.5 ? 'Ambos marcan' : 'Alguno no marca', pred.pBtts >= 0.5 ? pred.pBtts : 1 - pred.pBtts),
          row(pred.cards, state.cardLine, 'amarillas', 'amarillas'),
          row(pred.corners, state.cornerLine, 'córners'),
        ),
        missing ? h('p', { class: 'hint' }, `Las fuentes no publican ${missing} de esta liga.`) : null,
      ),
      block(
        'Marcadores más probables',
        h('ol', { class: 'scores' }, top.map((s) => h('li', null, h('b', null, `${s.home}–${s.away}`), h('span', null, pct(s.p))))),
      ),
    ),
  ];
}

function goalsTab(pred: Prediction, rates: LeagueRates): HTMLElement[] {
  const lines = [...pred.goals].sort((a, b) => a.line - b.line);
  return [
    highlightedLine(lines, 'goles', THRESHOLDS.goals, 'dato', RECOMMEND_LINES.goals, rates.goals),
    h(
      'div',
      { class: 'cols' },
      lines.map((m) => block(`${line(m.line)} goles`, h('div', { class: 'probs probs--stacked' }, sideRows(m, 'goles', 'dato')), historyTable(m, pred.home, pred.away, `Histórico de ${line(m.line)} goles`))),
    ),
  ];
}

/** Córners y Tarjetas comparten estructura: línea destacada, media esperada, línea a elegir y tabla. */
function marketTab(o: {
  pred: Prediction;
  lines: MarketLine[];
  expected: { home: number; away: number; total: number };
  unit: string;
  tint: Tint;
  threshold: number;
  allowed: readonly number[];
  options: readonly number[];
  league: LeagueRates['corners'];
  selected: number;
  note?: string;
  onLine: (l: number) => void;
}): HTMLElement[] {
  const { pred } = o;
  const m = findLine(o.lines, o.selected);
  return [
    h(
      'div',
      { class: 'cols' },
      highlightedLine(o.lines, o.unit, o.threshold, o.tint, o.allowed, o.league),
      block(
        `${o.unit[0].toUpperCase()}${o.unit.slice(1)} por partido, estimación`,
        figures([
          [pred.home, num2(o.expected.home)],
          [pred.away, num2(o.expected.away)],
          ['Total', num2(o.expected.total)],
        ]),
        o.note ? h('p', { class: 'hint' }, o.note) : null,
      ),
    ),
    h(
      'section',
      { class: 'block' },
      h('div', { class: 'block__head' }, h('h3', { class: 'block__title' }, 'Elige una línea'), lineSelect(`Línea de ${o.unit}`, o.options, o.selected, o.onLine)),
      m
        ? h('div', { class: 'cols' }, h('div', { class: `probs is-${o.tint}` }, sideRows(m, o.unit, o.tint)), historyTable(m, pred.home, pred.away, `Partidos con más de ${line(m.line)} ${o.unit}`))
        : h('p', { class: 'notice' }, 'Línea no disponible.'),
    ),
    block('Todas las líneas', linesTable(o.lines, o.unit, o.selected, pred.home, pred.away)),
  ];
}

function cornersTab(pred: Prediction, rates: LeagueRates, state: ViewState, rerender: () => void): HTMLElement[] {
  if (!pred.corners || !pred.expectedCorners) return [h('p', { class: 'notice' }, 'Las fuentes no publican los córners de esta liga.')];
  const options = CORNER_LINES.filter((l) => findLine(pred.corners, l));
  if (!findLine(pred.corners, state.cornerLine) && options.length) state.cornerLine = options[Math.floor(options.length / 2)];
  return marketTab({
    pred,
    lines: pred.corners,
    expected: pred.expectedCorners,
    unit: 'córners',
    tint: 'dato',
    threshold: THRESHOLDS.corners,
    allowed: RECOMMEND_LINES.corners,
    options,
    league: rates.corners,
    selected: state.cornerLine,
    onLine: (l) => {
      state.cornerLine = l;
      rerender();
      focusSelect();
    },
  });
}

function cardsTab(pred: Prediction, rates: LeagueRates, state: ViewState, rerender: () => void): HTMLElement[] {
  if (!pred.cards || !pred.expectedYellow) return [h('p', { class: 'notice' }, 'Las fuentes no publican las tarjetas de esta liga.')];
  const options = CARD_LINES.filter((l) => findLine(pred.cards, l));
  if (!findLine(pred.cards, state.cardLine) && options.length) state.cardLine = options[Math.floor(options.length / 2)];
  const f = pred.refereeFactor;
  return marketTab({
    pred,
    lines: pred.cards,
    expected: pred.expectedYellow,
    unit: 'amarillas',
    tint: 'amarillas',
    threshold: THRESHOLDS.cards,
    allowed: RECOMMEND_LINES.cards,
    options,
    league: rates.cards,
    selected: state.cardLine,
    note:
      f === null
        ? 'Sin ajuste por árbitro: no está asignado o no tiene historial.'
        : `El árbitro multiplica la estimación por ${num2(f)}${f > 1.02 ? ': saca más tarjetas de lo habitual.' : f < 0.98 ? ': saca menos tarjetas de lo habitual.' : ': está en la media.'}`,
    onLine: (l) => {
      state.cardLine = l;
      rerender();
      focusSelect();
    },
  });
}

/** Tras re-renderizar, devuelve el foco al desplegable de línea. */
function focusSelect(): void {
  requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('.block__head select')?.focus({ preventScroll: true }));
}

/** Carga el módulo de análisis solo cuando hace falta (es la parte más pesada de la web). */
function analysisTab(ctx: MatchViewContext): HTMLElement {
  const host = h('div', null, status('Cargando análisis de datos…'));
  void import('./analysis/view')
    .then((m) =>
      replaceChildren(host, m.matchAnalysis({ leagueId: ctx.homeLeagueId, team: ctx.pred.home }, { leagueId: ctx.awayLeagueId, team: ctx.pred.away }, ctx.analysis, ctx.state)),
    )
    .catch(() => replaceChildren(host, status('No se pudo cargar el análisis. Recarga la página para intentarlo de nuevo.', 'error')));
  return host;
}

/* -------------------------------- Estilo -------------------------------- */

const SCALES: { key: 'possession' | 'pressing' | 'directness' | 'setPieces' | 'aggression' | 'wingPlay'; label: string }[] = [
  { key: 'possession', label: 'Posesión' },
  { key: 'pressing', label: 'Presión' },
  { key: 'directness', label: 'Juego directo' },
  { key: 'setPieces', label: 'Balón parado' },
  { key: 'aggression', label: 'Agresividad' },
  { key: 'wingPlay', label: 'Juego por bandas' },
];

const sentences = (t: string) => t.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?](?=\S)[^.!?]*)*[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
/** De la ficha, la frase que mejor resume: la primera que lleva una cifra o, si no hay, la primera. */
function keySentence(text: string): string {
  const all = sentences(text);
  return all.find((s) => /\d/.test(s.replace(/\d-\d-\d(-\d)?/g, ''))) ?? all[0] ?? text;
}

function compareTable(caption: string, home: string, away: string, rows: [string, string, string][]): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'table table--versus' },
      h('caption', { class: 'sr-only' }, caption),
      h('thead', null, h('tr', null, h('td', null), h('th', { scope: 'col' }, home), h('th', { scope: 'col' }, away))),
      h('tbody', null, rows.map(([l, a, b]) => h('tr', null, h('th', { scope: 'row' }, l), h('td', null, a), h('td', null, b)))),
    ),
  );
}

function styleNotes(team: string, card: StyleCard | undefined): HTMLElement {
  if (!card) return block(team, h('p', { class: 'hint' }, 'Sin ficha de estilo para este equipo.'));
  const rest = sentences(card.summary).filter((s) => s !== keySentence(card.summary));
  return block(
    team,
    h(
      'ul',
      { class: 'notes' },
      h('li', null, keySentence(card.summary)),
      card.homeNotes ? h('li', null, card.homeNotes) : null,
      card.awayNotes ? h('li', null, card.awayNotes) : null,
    ),
    h(
      'details',
      { class: 'more' },
      h('summary', null, 'Más detalle y fuentes'),
      rest.length ? h('p', null, rest.join(' ')) : null,
      card.sources?.length
        ? h(
            'ul',
            { class: 'sources' },
            card.sources.map((s) => h('li', null, extLink(s.url, s.title || s.url), h('span', null, ` ${s.outlet}${s.date ? `, ${fmtDate(s.date.slice(0, 10), false)}` : ''}`))),
          )
        : null,
      card.updatedAt ? h('p', { class: 'hint' }, `Ficha del ${fmtDate(card.updatedAt.slice(0, 10), false)}.`) : null,
    ),
  );
}

function styleTab(ctx: MatchViewContext): HTMLElement[] {
  const { pred } = ctx;
  const find = (styles: StyleFile | null, t: string) => styles?.teams.find((c) => c.team === t);
  const a = find(ctx.homeStyles, pred.home);
  const b = find(ctx.awayStyles, pred.away);

  // Primero el dato medido; la valoración de la prensa, después y explicada
  const facts = h('div', { class: 'cols__cell' });
  if ([ctx.homeLeagueId, ctx.awayLeagueId].every((id) => ctx.analysis.index.has(id))) {
    replaceChildren(facts, block('En datos', status('Cargando datos de la temporada…')));
    void import('./analysis/view')
      .then((m) => m.styleFacts({ leagueId: ctx.homeLeagueId, team: pred.home }, { leagueId: ctx.awayLeagueId, team: pred.away }, ctx.analysis))
      .then((rows: StyleFact[]) => {
        if (!rows.length) return facts.remove();
        replaceChildren(
          facts,
          block('En datos', compareTable('Datos de estilo de la temporada', pred.home, pred.away, rows), h('p', { class: 'hint' }, 'Medias por partido esta temporada. Entre paréntesis, el puesto en su liga de más a menos.')),
        );
      })
      .catch(() => facts.remove());
  }
  if (!a && !b) return [facts, h('p', { class: 'notice' }, 'Todavía no hay fichas de estilo de estos equipos.')];

  const score = (c: StyleCard | undefined, k: (typeof SCALES)[number]['key']) => (c ? `${c[k]} de 5` : '—');
  return [
    h(
      'div',
      { class: 'cols' },
      facts.firstChild ? facts : null,
      block(
        'Según la prensa',
        compareTable('Valoración de estilo', pred.home, pred.away, [
          ['Entrenador', a?.coach ?? '—', b?.coach ?? '—'],
          ['Sistema', a?.formation || '—', b?.formation || '—'],
          ...SCALES.map((s): [string, string, string] => [s.label, score(a, s.key), score(b, s.key)]),
        ]),
        h('p', { class: 'hint' }, '1 es muy poco y 5 es mucho. Es una valoración orientativa a partir de las crónicas citadas, no una medición.'),
      ),
    ),
    h('div', { class: 'cols' }, styleNotes(pred.home, a), styleNotes(pred.away, b)),
  ];
}

/* ------------------------------ Referencias ----------------------------- */

function referenceLinks(): HTMLElement {
  const links: [string, string][] = [
    ['AdamChoi', 'https://www.adamchoi.co.uk'],
    ['Sofascore', 'https://www.sofascore.com/'],
    ['Flashscore', 'https://www.flashscore.es/'],
    ['FBref', 'https://fbref.com/es/'],
    ['Marca', 'https://www.marca.com/futbol.html'],
    ['AS', 'https://as.com/futbol/'],
  ];
  return h(
    'p',
    { class: 'ref-links' },
    h('span', null, 'Contrasta en'),
    links.map(([t, u]) => extLink(u, t, { 'aria-label': `${t} (abre en pestaña nueva)` })),
  );
}
