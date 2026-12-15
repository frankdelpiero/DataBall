/** Barra lateral de la liga: partidos próximos, creación manual y medias. */
import type { Fixture, LeagueData } from '../types';
import { leagueAverages } from '../model/index';
import { crest } from './components';
import { h, nextId } from './dom';
import { fmtDate, line, num2, pct, todayLocal } from './format';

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

export function upcomingList(data: LeagueData, selectedId: string | null, onPick: (c: FixtureChoice) => void): HTMLElement {
  const titleId = nextId('fixtures-title');
  const cutoff = Date.now() - 3 * 3600 * 1000;
  const fixtures = data.fixtures
    .filter((f) => {
      const t = new Date(f.date).getTime();
      return Number.isNaN(t) || t >= cutoff;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const body: HTMLElement =
    fixtures.length === 0
      ? h('p', { class: 'notice' }, 'No hay partidos próximos publicados para esta liga. Usa «Crear enfrentamiento» para analizar cualquier cruce.')
      : h(
          'ul',
          { class: 'fixture-list' },
          fixtures.map((f) =>
            h(
              'li',
              null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'fixture-btn',
                  'aria-current': f.id === selectedId ? 'true' : 'false',
                  'data-fixture-id': f.id,
                  onclick: () => onPick({ fixture: f, manual: false }),
                },
                h('span', { class: 'fixture-btn__teams' }, crest(f.home, 'xs'), h('span', null, `${f.home} – ${f.away}`), crest(f.away, 'xs')),
                h('span', { class: 'fixture-btn__date' }, fmtDate(f.date) + (f.round ? ` · ${f.round}` : '')),
              ),
            ),
          ),
        );

  return h('section', { class: 'card', 'aria-labelledby': titleId }, h('h2', { class: 'section-title', id: titleId }, 'Próximos partidos'), body);
}

export function manualForm(data: LeagueData, onCreate: (c: FixtureChoice) => void): HTMLElement {
  const titleId = nextId('manual-title');
  const teams = currentTeams(data);
  const refs = referees(data);
  const ids = { home: nextId('home'), away: nextId('away'), date: nextId('date'), ref: nextId('ref') };

  const teamSelect = (id: string, placeholder: string) =>
    h(
      'select',
      { id, class: 'select', required: true },
      h('option', { value: '' }, placeholder),
      teams.map((t) => h('option', { value: t }, t)),
    );
  const home = teamSelect(ids.home, 'Elige local…');
  const away = teamSelect(ids.away, 'Elige visitante…');
  const date = h('input', { id: ids.date, class: 'input', type: 'date', required: true });
  date.value = todayLocal();
  const ref = h(
    'select',
    { id: ids.ref, class: 'select', disabled: refs.length === 0 },
    h('option', { value: '' }, refs.length ? 'Sin especificar' : 'Sin datos de árbitros'),
    refs.map((r) => h('option', { value: r }, r)),
  );
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });

  const form = h(
    'form',
    { class: 'stack', novalidate: true },
    h(
      'div',
      { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', { for: ids.home }, 'Local'), home),
      h('div', { class: 'field' }, h('label', { for: ids.away }, 'Visitante'), away),
      h('div', { class: 'field' }, h('label', { for: ids.date }, 'Fecha'), date),
      h('div', { class: 'field' }, h('label', { for: ids.ref }, 'Árbitro (opcional)'), ref),
    ),
    error,
    h('button', { type: 'submit', class: 'btn btn--primary' }, 'Analizar enfrentamiento'),
  );

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    let msg = '';
    if (!home.value || !away.value) msg = 'Elige equipo local y visitante.';
    else if (home.value === away.value) msg = 'El local y el visitante deben ser equipos distintos.';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) msg = 'Indica una fecha válida.';
    if (msg) {
      error.textContent = msg;
      error.hidden = false;
      return;
    }
    error.hidden = true;
    const d = date.value;
    const r = ref.value || null;
    const fixture: Fixture = {
      id: `manual|${home.value}|${away.value}|${d}|${r ?? ''}`,
      date: d,
      home: home.value,
      away: away.value,
      referee: r,
      round: null,
    };
    onCreate({ fixture, manual: true });
  });

  return h(
    'section',
    { class: 'card', 'aria-labelledby': titleId },
    h('h2', { class: 'section-title', id: titleId }, 'Crear enfrentamiento'),
    teams.length === 0 ? h('p', { class: 'notice' }, 'No hay equipos disponibles en esta liga.') : form,
  );
}

export function averagesCard(data: LeagueData): HTMLElement {
  const titleId = nextId('avg-title');
  const avg = leagueAverages(data);
  const rows: [string, string][] = [
    ['Partidos', String(avg.matches)],
    ['Goles por partido', num2(avg.goals.total)],
    ['Local / visitante', `${num2(avg.goals.home)} / ${num2(avg.goals.away)}`],
    ['1 / X / 2', `${pct(avg.pHomeWin)} / ${pct(avg.pDraw)} / ${pct(avg.pAwayWin)}`],
    ['Ambos marcan', pct(avg.pBtts)],
  ];
  const o25 = avg.goals.over.find((o) => o.line === 2.5);
  if (o25) rows.push([`Más de ${line(2.5)} goles`, pct(o25.rate)]);
  rows.push(['Córners por partido', avg.corners ? num2(avg.corners.total) : 'Sin datos']);
  rows.push(['Amarillas por partido', avg.yellow ? num2(avg.yellow.total) : 'Sin datos']);

  return h(
    'section',
    { class: 'card', 'aria-labelledby': titleId },
    h('h2', { class: 'section-title', id: titleId }, `Medias de la liga${avg.season ? ` · ${avg.season}` : ''}`),
    h(
      'dl',
      { class: 'kv' },
      rows.flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
    ),
  );
}
