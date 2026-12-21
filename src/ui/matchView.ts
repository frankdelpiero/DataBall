/** Vista de partido: cabecera + pestañas accesibles. */
import type { MarketLine, Prediction, StyleCard, StyleFile } from '../types';
import { CARD_LINES, CORNER_LINES } from '../types';
import { append, extLink, h, nextId, replaceChildren } from './dom';
import { fmtDate, line, num2, pct } from './format';
import { RECOMMEND_LINES, THRESHOLDS } from '../model/recommend';
import {
  crest,
  likelySide,
  lineSelect,
  linesTable,
  marketCard,
  marketClass,
  probRow,
  recommendationCard,
  ringCard,
  sideRows,
  splitsSection,
  statTile,
  teamColor,
  type Market,
  type SplitMode,
} from './components';
import type { FixtureChoice } from './leaguePanel';
import { defaultCompare, type CompareState } from './analysis/compare';
import { matchAnalysis, type AnalysisContext } from './analysis/view';

export type TabKey = 'resumen' | 'goles' | 'corners' | 'tarjetas' | 'estilo' | 'analisis';

/** Estado de la vista que se conserva al cambiar de partido. */
export interface ViewState {
  tab: TabKey;
  cornerLine: number;
  cardLine: number;
  splitMode: SplitMode;
  compare: CompareState;
}

export function defaultViewState(): ViewState {
  return { tab: 'resumen', cornerLine: 9.5, cardLine: 4.5, splitMode: 'venue', compare: defaultCompare() };
}

const TABS: { key: TabKey; label: string; market: Market }[] = [
  { key: 'resumen', label: 'Resumen', market: 'goals' },
  { key: 'goles', label: 'Goles', market: 'goals' },
  { key: 'corners', label: 'Córners', market: 'corners' },
  { key: 'tarjetas', label: 'Tarjetas', market: 'cards' },
  { key: 'estilo', label: 'Estilo', market: 'violet' },
  { key: 'analisis', label: 'Análisis', market: 'goals' },
];

const RELIABILITY_TEXT: Record<Prediction['reliability'], string> = {
  alta: 'Fiabilidad alta',
  media: 'Fiabilidad media',
  baja: 'Fiabilidad baja',
};
const RELIABILITY_HINT: Record<Prediction['reliability'], string> = {
  alta: 'Ambos equipos tienen al menos 10 partidos en su contexto (casa/fuera) esta temporada.',
  media: 'Al menos 5 partidos en el contexto relevante de cada equipo.',
  baja: 'Pocos partidos en el contexto relevante: tómalo con cautela.',
};

function findLine(lines: MarketLine[] | null, l: number): MarketLine | undefined {
  return lines?.find((m) => Math.abs(m.line - l) < 1e-9);
}

export interface MatchViewContext {
  choice: FixtureChoice;
  pred: Prediction;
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
}

function boardTeam(team: string, origin: string | null | undefined): HTMLElement {
  return h(
    'div',
    { class: 'board__team' },
    crest(team),
    h('span', { class: 'board__name' }, team),
    origin ? h('span', { class: 'board__origin' }, origin) : null,
  );
}

function x12Bar(pred: Prediction): HTMLElement {
  const parts: { key: '1' | 'x' | '2'; p: number; label: string; long: string }[] = [
    { key: '1', p: pred.pHome, label: '1', long: pred.home },
    { key: 'x', p: pred.pDraw, label: 'X', long: 'Empate' },
    { key: '2', p: pred.pAway, label: '2', long: pred.away },
  ];
  const sum = parts.reduce((a, b) => a + b.p, 0) || 1;
  return h(
    'div',
    { class: 'x12' },
    h(
      'div',
      {
        class: 'x12__bar',
        role: 'img',
        'aria-label': `Probabilidades 1X2: victoria ${pred.home} ${pct(pred.pHome)}, empate ${pct(pred.pDraw)}, victoria ${pred.away} ${pct(pred.pAway)}`,
      },
      parts.map((x) => h('span', { class: `x12__seg x12__seg--${x.key}`, style: `flex:${((x.p / sum) * 100).toFixed(2)} 1 0` })),
    ),
    h(
      'div',
      { class: 'x12__legend', 'aria-hidden': 'true' },
      parts.map((x) =>
        h(
          'div',
          { class: `x12__item x12__item--${x.key}` },
          h('span', { class: 'x12__pct' }, pct(x.p)),
          h('span', { class: 'x12__lbl' }, `${x.label} · ${x.long}`),
        ),
      ),
    ),
  );
}

function scoreboard(ctx: MatchViewContext): HTMLElement {
  const { choice, pred } = ctx;
  const f = choice.fixture;
  const sep = () => h('span', { class: 'meta-sep', 'aria-hidden': 'true' }, '·');
  return h(
    'div',
    { class: 'card match-head', style: `--crest-home:${teamColor(pred.home)};--crest-away:${teamColor(pred.away)}` },
    h(
      'div',
      { class: 'match-head__meta' },
      ctx.cross ? h('span', { class: 'badge badge--comp' }, ctx.leagueName) : h('span', { class: 'meta-item' }, ctx.leagueName),
      sep(),
      h('span', { class: 'meta-item' }, fmtDate(f.date, !choice.manual)),
      sep(),
      h('span', { class: 'meta-item' }, `Árbitro: ${f.referee ?? 'sin asignar'}`),
      choice.manual ? h('span', { class: 'badge badge--neutral' }, ctx.cross ? 'Cruce manual' : 'Enfrentamiento manual') : null,
      h('span', { class: `badge badge--${pred.reliability}`, title: RELIABILITY_HINT[pred.reliability] }, RELIABILITY_TEXT[pred.reliability]),
    ),
    h('h2', { class: 'match-head__teams sr-only', tabindex: -1 }, `${pred.home} contra ${pred.away}`),
    h(
      'div',
      { class: 'board' },
      boardTeam(pred.home, ctx.homeOrigin),
      h(
        'div',
        { class: 'board__center' },
        h(
          'div',
          { class: 'board__xg', 'aria-label': `Goles esperados: ${num2(pred.lambdaHome)} a ${num2(pred.lambdaAway)}` },
          h('span', null, num2(pred.lambdaHome)),
          h('span', { class: 'board__xg-dash', 'aria-hidden': 'true' }, '–'),
          h('span', null, num2(pred.lambdaAway)),
        ),
        h('span', { class: 'board__label' }, 'Goles esperados'),
      ),
      boardTeam(pred.away, ctx.awayOrigin),
    ),
    x12Bar(pred),
    ctx.cross ? h('p', { class: 'cross-note' }, 'Cruce estimado con datos de liga doméstica ajustados por nivel de liga') : null,
  );
}

export function matchView(ctx: MatchViewContext): HTMLElement {
  const { pred, state } = ctx;
  const base = nextId('mv');

  const header = scoreboard(ctx);

  const tablist = h('div', { class: 'tablist', role: 'tablist', 'aria-label': 'Secciones del análisis' });
  const indicator = h('span', { class: 'tab-indicator', 'aria-hidden': 'true' });
  const panel = h('div', { class: 'tabpanel', role: 'tabpanel', tabindex: 0 });
  const tabButtons = TABS.map((t) =>
    h('button', { type: 'button', class: 'tab', role: 'tab', id: `${base}-tab-${t.key}`, 'aria-controls': `${base}-panel` }, t.label),
  );
  panel.id = `${base}-panel`;

  /** Coloca la "píldora" animada bajo la pestaña activa. */
  function placeIndicator(): void {
    const i = TABS.findIndex((t) => t.key === state.tab);
    const b = tabButtons[i];
    if (!b || !b.offsetWidth) return;
    indicator.style.width = `${b.offsetWidth}px`;
    indicator.style.transform = `translateX(${b.offsetLeft}px)`;
    indicator.classList.add('is-ready');
    tablist.classList.add('has-indicator');
  }

  function renderPanel(): void {
    tabButtons.forEach((b, i) => {
      const selected = TABS[i].key === state.tab;
      b.setAttribute('aria-selected', selected ? 'true' : 'false');
      b.tabIndex = selected ? 0 : -1;
    });
    const market = TABS.find((t) => t.key === state.tab)?.market ?? 'goals';
    tablist.className = `tablist ${marketClass(market)}${indicator.classList.contains('is-ready') ? ' has-indicator' : ''}`;
    panel.className = `tabpanel ${marketClass(market)}`;
    placeIndicator();
    panel.setAttribute('aria-labelledby', `${base}-tab-${state.tab}`);
    const rerender = () => renderPanel();
    let content: HTMLElement[];
    switch (state.tab) {
      case 'resumen':
        content = summaryTab(pred, state);
        break;
      case 'goles':
        content = goalsTab(pred);
        break;
      case 'corners':
        content = cornersTab(pred, state, rerender);
        break;
      case 'tarjetas':
        content = cardsTab(pred, state, rerender);
        break;
      case 'estilo':
        content = styleTab(ctx);
        break;
      case 'analisis':
        // Ya incluye su propia tabla de casa y fuera: no necesita la de contexto
        replaceChildren(panel, matchAnalysis({ leagueId: ctx.homeLeagueId, team: pred.home }, { leagueId: ctx.awayLeagueId, team: pred.away }, ctx.analysis, state.compare));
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
    state.tab = TABS[i].key;
    renderPanel();
    if (focus) tabButtons[i].focus();
  }

  tabButtons.forEach((b, i) => {
    b.addEventListener('click', () => select(i, false));
    b.addEventListener('keydown', (ev) => {
      const n = TABS.length;
      let next = -1;
      if (ev.key === 'ArrowRight') next = (i + 1) % n;
      else if (ev.key === 'ArrowLeft') next = (i - 1 + n) % n;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = n - 1;
      if (next >= 0) {
        ev.preventDefault();
        select(next, true);
      }
    });
  });
  append(tablist, indicator, tabButtons);
  renderPanel();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => placeIndicator()).observe(tablist);
  } else {
    requestAnimationFrame(placeIndicator);
  }

  return h('article', { class: 'stack', 'aria-label': `Análisis ${pred.home} contra ${pred.away}` }, header, h('div', { class: 'card' }, tablist, panel), referenceLinks(pred));
}

/* ------------------------------- Pestañas ------------------------------- */

function summaryTab(pred: Prediction, state: ViewState): HTMLElement[] {
  const o25 = findLine(pred.goals, 2.5);
  const cl = findLine(pred.corners, state.cornerLine);
  const yl = findLine(pred.cards, state.cardLine);
  const total = pred.lambdaHome + pred.lambdaAway;

  // Cada anillo muestra el lado más probable de la línea: «Más de» o «Menos de».
  const ring = (m: MarketLine | undefined, l: number, unit: string, market: Market, missing: string) => {
    if (!m) return ringCard(`Más de ${line(l)} ${unit}`, null, market, missing);
    const s = likelySide(m);
    return ringCard(`${s.label} ${line(l)} ${unit}`, s.p, market);
  };
  return [
    h(
      'div',
      { class: 'grid-4' },
      ring(o25, 2.5, 'goles', 'goals', 'Sin datos'),
      ring(cl, state.cornerLine, 'córners', 'corners', 'Sin datos de córners'),
      ring(yl, state.cardLine, 'amarillas', 'cards', 'Sin datos de tarjetas'),
      ringCard('Ambos marcan', pred.pBtts, 'violet'),
    ),
    h(
      'div',
      { class: 'grid-2' },
      h(
        'section',
        { class: 'card stack m-goals' },
        h('h3', { class: 'card__title', style: 'margin:0' }, 'Resultado (1X2)'),
        probRow(`Victoria ${pred.home}`, pred.pHome, { market: 'goals' }),
        probRow('Empate', pred.pDraw, { market: 'neutral' }),
        probRow(`Victoria ${pred.away}`, pred.pAway, { market: 'violet' }),
      ),
      h(
        'section',
        { class: 'card stack m-goals' },
        h('h3', { class: 'card__title', style: 'margin:0' }, 'Goles esperados'),
        h(
          'div',
          { class: 'stat-tiles' },
          statTile(pred.home, num2(pred.lambdaHome)),
          statTile(pred.away, num2(pred.lambdaAway)),
          statTile('Total', num2(total), undefined, { total: true }),
        ),
        probRow('Ambos marcan', pred.pBtts, { market: 'violet' }),
      ),
    ),
    h(
      'section',
      { class: 'card m-goals' },
      h('h3', { class: 'card__title' }, 'Marcadores más probables'),
      h(
        'ol',
        { class: 'score-list' },
        pred.topScores.slice(0, 6).map((s) =>
          h(
            'li',
            { class: 'score-chip' },
            h('span', { class: 'score-chip__score' }, `${s.home}-${s.away}`),
            h('span', { class: 'score-chip__p' }, pct(s.p)),
          ),
        ),
      ),
    ),
  ];
}

function goalsTab(pred: Prediction): HTMLElement[] {
  const lines = [...pred.goals].sort((a, b) => a.line - b.line);
  return [
    recommendationCard(lines, 'goles', THRESHOLDS.goals, 'goals', RECOMMEND_LINES.goals),
    h(
      'div',
      { class: 'card' },
      h('h3', { class: 'card__title' }, 'Goles esperados'),
      h(
        'div',
        { class: 'stat-tiles' },
        statTile(pred.home, num2(pred.lambdaHome)),
        statTile(pred.away, num2(pred.lambdaAway)),
        statTile('Total', num2(pred.lambdaHome + pred.lambdaAway), undefined, { total: true }),
      ),
    ),
    ...lines.map((m) => marketCard(`Línea ${line(m.line)} goles`, m, pred, 'goals', 'goles')),
  ];
}

function expectedTiles(title: string, e: { home: number; away: number; total: number }, pred: Prediction, extra?: HTMLElement | null): HTMLElement {
  return h(
    'div',
    { class: 'card' },
    h('h3', { class: 'card__title' }, title),
    h('div', { class: 'stat-tiles' }, statTile(pred.home, num2(e.home)), statTile(pred.away, num2(e.away)), statTile('Total', num2(e.total), undefined, { total: true })),
    extra ?? null,
  );
}

function cornersTab(pred: Prediction, state: ViewState, rerender: () => void): HTMLElement[] {
  if (!pred.corners || !pred.expectedCorners) {
    return [h('p', { class: 'notice' }, 'Esta liga no publica córners en las fuentes gratuitas.')];
  }
  const available = CORNER_LINES.filter((l) => findLine(pred.corners, l));
  if (!findLine(pred.corners, state.cornerLine) && available.length) state.cornerLine = available[Math.floor(available.length / 2)];
  const m = findLine(pred.corners, state.cornerLine);
  return [
    recommendationCard(pred.corners, 'córners', THRESHOLDS.corners, 'corners', RECOMMEND_LINES.corners),
    expectedTiles('Córners esperados', pred.expectedCorners, pred),
    h(
      'div',
      { class: 'card stack' },
      h(
        'div',
        { class: 'line-head' },
        h('h3', { class: 'card__title', style: 'margin:0' }, 'Línea de córners'),
        lineSelect('Línea de córners totales', available, state.cornerLine, (l) => {
          state.cornerLine = l;
          rerender();
          focusSelect();
        }),
      ),
      ...(m ? sideRows(m, 'córners', 'corners') : []),
    ),
    m ? historyCard(m, pred, `Histórico: partidos con más de ${line(m.line)} córners`, 'corners') : h('p', { class: 'notice' }, 'Línea no disponible.'),
    h('div', { class: 'card' }, h('h3', { class: 'card__title' }, 'Todas las líneas'), linesTable(pred.corners, 'córners', state.cornerLine, pred.home, pred.away)),
  ];
}

function cardsTab(pred: Prediction, state: ViewState, rerender: () => void): HTMLElement[] {
  if (!pred.cards || !pred.expectedYellow) {
    return [h('p', { class: 'notice' }, 'Esta liga no publica tarjetas en las fuentes gratuitas.')];
  }
  const available = CARD_LINES.filter((l) => findLine(pred.cards, l));
  if (!findLine(pred.cards, state.cardLine) && available.length) state.cardLine = available[Math.floor(available.length / 2)];
  const m = findLine(pred.cards, state.cardLine);
  const refText =
    pred.refereeFactor !== null
      ? `Factor árbitro: ×${num2(pred.refereeFactor)} (${pred.refereeFactor > 1.02 ? 'más tarjetas de lo habitual' : pred.refereeFactor < 0.98 ? 'menos tarjetas de lo habitual' : 'neutro'})`
      : 'Sin factor de árbitro (árbitro no asignado o sin historial).';
  return [
    recommendationCard(pred.cards, 'amarillas', THRESHOLDS.cards, 'cards', RECOMMEND_LINES.cards),
    expectedTiles('Amarillas esperadas', pred.expectedYellow, pred, h('p', { class: 'muted small', style: 'margin:10px 0 0' }, refText)),
    h(
      'div',
      { class: 'card stack' },
      h(
        'div',
        { class: 'line-head' },
        h('h3', { class: 'card__title', style: 'margin:0' }, 'Línea de amarillas'),
        lineSelect('Línea de amarillas totales', available, state.cardLine, (l) => {
          state.cardLine = l;
          rerender();
          focusSelect();
        }),
      ),
      ...(m ? sideRows(m, 'amarillas', 'cards') : []),
    ),
    m ? historyCard(m, pred, `Histórico: partidos con más de ${line(m.line)} amarillas`, 'cards') : h('p', { class: 'notice' }, 'Línea no disponible.'),
    h('div', { class: 'card' }, h('h3', { class: 'card__title' }, 'Todas las líneas'), linesTable(pred.cards, 'amarillas', state.cardLine, pred.home, pred.away)),
  ];
}

/** Tras re-renderizar, devuelve el foco al desplegable de línea. */
function focusSelect(): void {
  requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('.line-head select')?.focus());
}

function historyCard(m: MarketLine, pred: Prediction, title: string, market: Market): HTMLElement {
  const wrap = marketCard(title, m, pred, market);
  // En esta vista las probabilidades ya se muestran arriba: dejamos solo la tabla.
  wrap.querySelectorAll('.prob').forEach((el) => el.remove());
  return wrap;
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

function scaleRow(label: string, v: number): HTMLElement {
  const val = Math.max(0, Math.min(5, Math.round(v)));
  return h(
    'div',
    { class: 'scale' },
    h('span', null, label),
    h(
      'span',
      { class: 'scale__segs', role: 'img', 'aria-label': `${label}: ${val} de 5` },
      [1, 2, 3, 4, 5].map((i) => h('span', { class: i <= val ? 'scale__seg is-on' : 'scale__seg' })),
    ),
  );
}

function styleHead(team: string, role: string): HTMLElement {
  return h('div', { class: 'style-head' }, crest(team, 'sm'), h('h3', { class: 'card__title' }, `${team} `, h('span', { class: 'card__subtitle' }, role)));
}

function styleCard(team: string, role: string, card: StyleCard | undefined, missing: string): HTMLElement {
  if (!card) {
    return h('section', { class: 'card' }, styleHead(team, role), h('p', { class: 'muted', style: 'margin:0' }, missing));
  }
  return h(
    'section',
    { class: 'card' },
    styleHead(team, role),
    h(
      'div',
      { class: 'style-meta' },
      h('span', null, `Sistema: ${card.formation || '—'}`),
      h('span', null, `Entrenador: ${card.coach ?? '—'}`),
      card.updatedAt ? h('span', null, `Actualizada: ${fmtDate(card.updatedAt.slice(0, 10), false)}`) : null,
    ),
    h('p', { class: 'style-summary' }, card.summary),
    h('div', { class: 'stack', style: 'gap:6px;margin-bottom:12px' }, SCALES.map((s) => scaleRow(s.label, card[s.key]))),
    h('div', { class: 'stack', style: 'gap:6px;margin-bottom:12px' }, h('p', { class: 'note' }, h('strong', null, 'En casa: '), card.homeNotes || '—'), h('p', { class: 'note' }, h('strong', null, 'Fuera: '), card.awayNotes || '—')),
    card.sources?.length
      ? [
          h('h4', { class: 'section-title' }, 'Fuentes'),
          h(
            'ul',
            { class: 'sources' },
            card.sources.map((s) =>
              h('li', null, extLink(s.url, s.title || s.url), h('span', { class: 'muted' }, ` — ${s.outlet}${s.date ? `, ${fmtDate(s.date.slice(0, 10), false)}` : ''}`)),
            ),
          ),
        ]
      : null,
  );
}

function styleTab(ctx: MatchViewContext): HTMLElement[] {
  const { pred } = ctx;
  const find = (styles: StyleFile | null, t: string) => styles?.teams.find((c) => c.team === t);
  const out: HTMLElement[] = [];
  if (!ctx.cross && !ctx.homeStyles) out.push(h('p', { class: 'notice' }, 'Todavía no hay fichas de estilo para esta liga.'));
  const missing = (styles: StyleFile | null) =>
    styles ? 'Sin ficha de estilo para este equipo.' : ctx.cross ? 'Su liga todavía no tiene fichas de estilo.' : 'Sin ficha de estilo para este equipo.';
  const role = (r: string, origin: string | null | undefined) => (ctx.cross && origin ? `${r} · ${origin}` : r);
  out.push(
    h(
      'div',
      { class: 'grid-2' },
      styleCard(pred.home, role('local', ctx.homeOrigin), find(ctx.homeStyles, pred.home), missing(ctx.homeStyles)),
      styleCard(pred.away, role('visitante', ctx.awayOrigin), find(ctx.awayStyles, pred.away), missing(ctx.awayStyles)),
    ),
  );
  return out;
}

/* ------------------------------ Referencias ----------------------------- */

function referenceLinks(pred: Prediction): HTMLElement {
  const links: [string, string][] = [
    ['AdamChoi', 'https://www.adamchoi.co.uk'],
    ['Sofascore', 'https://www.sofascore.com/'],
    ['Flashscore', 'https://www.flashscore.es/'],
    ['FBref', 'https://fbref.com/es/'],
    ['Marca', 'https://www.marca.com/futbol.html'],
    ['AS', 'https://as.com/futbol/'],
  ];
  const id = nextId('refs');
  return h(
    'section',
    { class: 'card', 'aria-labelledby': id },
    h('h3', { class: 'section-title', id }, 'Consultar en otras fuentes'),
    h('div', { class: 'ref-links' }, links.map(([t, u]) => extLink(u, t, { 'aria-label': `${t} (abre en pestaña nueva)` }))),
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, `Busca «${pred.home}» o «${pred.away}» en cada sitio para contrastar.`),
  );
}

