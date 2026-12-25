/** Selección de partido y portada de la liga: próximos partidos ya pronosticados y medias. */
import type { Fixture, LeagueData, Prediction } from '../types';
import { leagueAverages } from '../model/index';
import { block, crest } from './components';
import { h, nextId, replaceChildren } from './dom';
import { dayAndTime, fmtDate, line, num2, pct, todayLocal } from './format';
import { teamPicker } from './teamPicker';

export interface FixtureChoice {
  fixture: Fixture;
  manual: boolean;
}

/** Equipos presentes en la temporada más reciente (orden alfabético). */
export function currentTeams(data: LeagueData): string[] {
  const seasons = [...new Set(data.matches.map((m) => m.season))].sort();
  const last = seasons[seasons.length - 1];
  const set = new Set<string>();
  for (const m of data.matches) if (m.season === last) set.add(m.home).add(m.away);
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Árbitros vistos en la liga, ordenados por nombre. */
export function referees(data: LeagueData): string[] {
  const set = new Set<string>();
  for (const m of data.matches) if (m.referee) set.add(m.referee);
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

export function manualFixture(home: string, away: string, date: string, referee: string | null): Fixture {
  return { id: `manual|${home}|${away}|${date}|${referee ?? ''}`, date, home, away, referee, round: null };
}

/* ------------------------------- Selección ------------------------------ */

export interface MatchForm {
  el: HTMLElement;
  /** Refleja en los controles el partido que se está viendo. */
  show(f: Fixture): void;
}

export function matchForm(data: LeagueData, onCreate: (c: FixtureChoice) => void): MatchForm {
  const teams = currentTeams(data);
  const refs = referees(data);
  const ids = { date: nextId('date'), ref: nextId('ref') };
  const options = teams.map((t) => ({ value: t, label: t, kitTeam: t, group: '' }));
  const picker = (label: string, placeholder: string) => teamPicker({ label, placeholder, options, value: '', onChange: () => (error.hidden = true) });

  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const home = picker('Local', 'Elige local…');
  const away = picker('Visitante', 'Elige visitante…');
  const date = h('input', { id: ids.date, class: 'input', type: 'date', required: true });
  date.value = todayLocal();
  const ref = h('select', { id: ids.ref, class: 'select' }, h('option', { value: '' }, 'Sin especificar'), refs.map((r) => h('option', { value: r }, r)));

  const form = h(
    'form',
    { class: 'match-form', novalidate: true },
    home.el,
    away.el,
    h('div', { class: 'field field--date' }, h('label', { for: ids.date }, 'Fecha'), date),
    refs.length ? h('div', { class: 'field field--ref' }, h('label', { for: ids.ref }, 'Árbitro (opcional)'), ref) : null,
    h('button', { type: 'submit', class: 'btn btn--primary' }, 'Analizar'),
    h('div', { class: 'match-form__more' }, error),
  );

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const [hv, av] = [home.value(), away.value()];
    let msg = '';
    if (!hv || !av) msg = 'Elige equipo local y visitante.';
    else if (hv === av) msg = 'El local y el visitante deben ser equipos distintos.';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) msg = 'Indica una fecha válida.';
    error.textContent = msg;
    error.hidden = !msg;
    if (!msg) onCreate({ fixture: manualFixture(hv, av, date.value, ref.value || null), manual: true });
  });

  return {
    el: teams.length ? form : h('p', { class: 'notice' }, 'No hay equipos disponibles en esta liga.'),
    show(f) {
      home.setValue(f.home);
      away.setValue(f.away);
      date.value = f.date.slice(0, 10);
      ref.value = f.referee && refs.includes(f.referee) ? f.referee : '';
      error.hidden = true;
    },
  };
}

/* ------------------------------- Portada -------------------------------- */

const FIRST_FIXTURES = 10;

export function upcoming(data: LeagueData): Fixture[] {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  return data.fixtures.filter((f) => !(new Date(f.date).getTime() < cutoff)).sort((a, b) => a.date.localeCompare(b.date));
}

/** Fila pulsable de un partido con su 1X2 y la línea de 2,5 goles. */
function fixtureRow(f: Fixture, p: Prediction | null, selected: boolean, onPick: () => void): HTMLElement {
  const [, time] = dayAndTime(f.date);
  const x12 = p ? [p.pHome, p.pDraw, p.pAway] : [];
  const o25 = p?.goals.find((g) => g.line === 2.5)?.pOver;
  const cell = (label: string, v: number | undefined, strong = false) =>
    h('span', { class: `fixture__p${strong ? ' is-top' : ''}` }, h('small', null, label), v === undefined ? '—' : pct(v));
  return h(
    'li',
    null,
    h(
      'button',
      { type: 'button', class: 'fixture', 'aria-current': selected ? 'true' : 'false', 'data-fixture-id': f.id, onclick: onPick },
      h('span', { class: 'fixture__time' }, time),
      h('span', { class: 'fixture__teams' }, h('span', null, crest(f.home, 'xs'), f.home), h('span', null, crest(f.away, 'xs'), f.away)),
      ['1', 'X', '2'].map((l, i) => cell(l, x12[i], x12[i] === Math.max(...x12))),
      cell('+2,5', o25),
    ),
  );
}

function fixtureList(fixtures: Fixture[], selectedId: string | null, predictFor: (f: Fixture) => Prediction | null, onPick: (c: FixtureChoice) => void): HTMLElement {
  const host = h('div', { class: 'fixtures' });
  const paint = (count: number) => {
    const days: [string, HTMLElement[]][] = [];
    for (const f of fixtures.slice(0, count)) {
      const [day] = dayAndTime(f.date);
      if (days.at(-1)?.[0] !== day) days.push([day, []]);
      days.at(-1)![1].push(fixtureRow(f, predictFor(f), f.id === selectedId, () => onPick({ fixture: f, manual: false })));
    }
    const rest = fixtures.length - count;
    replaceChildren(
      host,
      days.map(([day, rows]) => h('div', null, h('h4', { class: 'fixtures__day' }, day), h('ul', null, rows))),
      rest > 0 ? h('button', { type: 'button', class: 'btn', onclick: () => paint(fixtures.length) }, `Ver ${rest} partidos más`) : null,
    );
  };
  paint(FIRST_FIXTURES);
  return host;
}

function averages(data: LeagueData): HTMLElement {
  const avg = leagueAverages(data);
  const o25 = avg.goals.over.find((o) => o.line === 2.5);
  const rows: [string, string][] = [
    ['Partidos jugados', String(avg.matches)],
    ['Goles por partido', num2(avg.goals.total)],
    ['Goles del local', num2(avg.goals.home)],
    ['Goles del visitante', num2(avg.goals.away)],
    ['Gana el local', pct(avg.pHomeWin)],
    ['Empate', pct(avg.pDraw)],
    ['Gana el visitante', pct(avg.pAwayWin)],
    ['Ambos marcan', pct(avg.pBtts)],
  ];
  if (o25) rows.push([`Más de ${line(2.5)} goles`, pct(o25.rate)]);
  if (avg.corners) rows.push(['Córners por partido', num2(avg.corners.total)]);
  if (avg.yellow) rows.push(['Amarillas por partido', num2(avg.yellow.total)]);
  return block(`Medias${avg.season ? ` de ${avg.season}` : ''}`, h('dl', { class: 'kv' }, rows.map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v)))));
}

export function leagueHome(o: {
  name: string;
  data: LeagueData;
  selectedId: string | null;
  predictFor: (f: Fixture) => Prediction | null;
  onPick: (c: FixtureChoice) => void;
}): HTMLElement {
  const fixtures = upcoming(o.data);
  const until = o.data.matches.at(-1)?.date;
  return h(
    'section',
    { class: 'sheet home' },
    h(
      'header',
      { class: 'sheet__head' },
      h('h2', { class: 'title' }, o.name),
      until ? h('p', { class: 'hint' }, `Resultados hasta el ${fmtDate(until, false)}.`) : null,
    ),
    h(
      'div',
      { class: 'cols cols--wide-first' },
      fixtures.length
        ? block('Próximos partidos', fixtureList(fixtures, o.selectedId, o.predictFor, o.onPick))
        : block('Próximos partidos', h('p', { class: 'hint' }, 'No hay partidos anunciados para los próximos días. Elige arriba dos equipos para ver su pronóstico.')),
      averages(o.data),
    ),
  );
}
