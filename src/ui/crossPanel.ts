/** Panel lateral del modo europeo: cruce entre equipos de ligas distintas. */
import type { Fixture, LeagueData, LeagueInfo } from '../types';
import { h, nextId, replaceChildren, store } from './dom';
import { loadLeague } from './data';
import { fmtDate, tierLabel, todayLocal } from './format';
import { currentTeams } from './leaguePanel';
import { isEuropean } from './leagueSelector';
import { crest } from './components';
import { competitionParticipants, participantsSeason, type Participant } from './kits';
import { normName } from './text';
import { teamPicker, type PickerOption, type TeamPicker } from './teamPicker';

export interface CrossPick {
  leagueId: string;
  team: string;
}

export interface CrossRequest {
  home: CrossPick;
  away: CrossPick;
  date: string;
  referee: string | null;
  /** Id del partido de la competición, si se eligió de la lista. */
  fixtureId: string | null;
  round: string | null;
  manual: boolean;
}

type Side = 'home' | 'away';

type Mode = 'comp' | 'leagues';

interface FormState {
  homeLeague: string;
  homeTeam: string;
  awayLeague: string;
  awayTeam: string;
  date: string;
  mode: Mode;
  /** Equipo elegido en la lista de participantes, por competición ("liga|equipo"). */
  picks: Record<string, { home: string; away: string }>;
}

const STATE_KEY = 'ap.cross';

function loadState(domestic: LeagueInfo[]): FormState {
  const has = (id: string) => domestic.some((l) => l.id === id);
  const first = domestic[0]?.id ?? '';
  const def: FormState = {
    homeLeague: has('esp-1') ? 'esp-1' : first,
    homeTeam: '',
    awayLeague: has('ger-1') ? 'ger-1' : has('eng-1') ? 'eng-1' : first,
    awayTeam: '',
    date: todayLocal(),
    mode: 'comp',
    picks: {},
  };
  try {
    const raw = store.get(STATE_KEY);
    if (!raw) return def;
    const s = JSON.parse(raw) as Partial<FormState>;
    return {
      homeLeague: typeof s.homeLeague === 'string' && has(s.homeLeague) ? s.homeLeague : def.homeLeague,
      homeTeam: typeof s.homeTeam === 'string' ? s.homeTeam : '',
      awayLeague: typeof s.awayLeague === 'string' && has(s.awayLeague) ? s.awayLeague : def.awayLeague,
      awayTeam: typeof s.awayTeam === 'string' ? s.awayTeam : '',
      // La fecha no se recuerda: por defecto, hoy.
      date: def.date,
      mode: s.mode === 'leagues' ? 'leagues' : 'comp',
      picks: s.picks && typeof s.picks === 'object' ? s.picks : {},
    };
  } catch {
    return def;
  }
}

/** Ligas domésticas con datos, ordenadas por país y nivel. */
export function domesticLeagues(leagues: LeagueInfo[]): LeagueInfo[] {
  return leagues
    .filter((l) => !isEuropean(l) && l.matchCount > 0)
    .sort((a, b) => a.country.localeCompare(b.country, 'es') || (a.tier || 99) - (b.tier || 99) || a.name.localeCompare(b.name, 'es'));
}

export function leagueOriginLabel(l: LeagueInfo | undefined): string | null {
  return l ? `${l.name} · ${l.country}` : null;
}

/* ----------------------- Búsqueda de equipos por nombre ----------------------- */

export { normName };

function findIn(data: LeagueData, name: string): string | null {
  const teams = currentTeams(data);
  if (teams.includes(name)) return name;
  const n = normName(name);
  return teams.find((t) => normName(t) === n) ?? null;
}

/**
 * Busca un equipo por nombre en las ligas domésticas (coincidencia exacta o normalizada).
 * Recorre primero las ligas preferidas y después por nivel (primeras divisiones antes).
 */
export async function resolveTeam(name: string, domestic: LeagueInfo[], preferred: string[] = []): Promise<CrossPick | null> {
  const order = [...domestic].sort((a, b) => {
    const pa = preferred.indexOf(a.id);
    const pb = preferred.indexOf(b.id);
    const ra = pa < 0 ? 99 : pa;
    const rb = pb < 0 ? 99 : pb;
    return ra - rb || (a.tier || 99) - (b.tier || 99);
  });
  for (const l of order) {
    try {
      const b = await loadLeague(l.id);
      const t = findIn(b.data, name);
      if (t) return { leagueId: l.id, team: t };
    } catch {
      /* liga no disponible: seguir buscando */
    }
  }
  return null;
}

/** Valor de opción de un participante con datos ("liga|equipo"). */
function pickValue(p: { leagueId: string; team: string }): string {
  return `${p.leagueId}|${p.team}`;
}

function parsePick(v: string): CrossPick | null {
  const i = v.indexOf('|');
  if (i <= 0 || v.startsWith('nodata|')) return null;
  return { leagueId: v.slice(0, i), team: v.slice(i + 1) };
}

/** Busca un equipo (nombre de la API o de la prensa) entre los participantes de la competición. */
export function matchParticipant(compId: string, name: string): CrossPick | null {
  const list = competitionParticipants(compId);
  if (!list) return null;
  const n = normName(name);
  const p = list.find((x) => x.leagueId && x.dataName && (normName(x.name) === n || normName(x.dataName) === n));
  return p?.leagueId && p.dataName ? { leagueId: p.leagueId, team: p.dataName } : null;
}

/** Nombre "de prensa" de un equipo si figura en alguna lista de participantes. */
export function displayName(compId: string, pick: CrossPick): string {
  const p = competitionParticipants(compId)?.find((x) => x.leagueId === pick.leagueId && x.dataName === pick.team);
  return p?.name ?? pick.team;
}

/* --------------------------------- Panel --------------------------------- */

export interface CrossPanel {
  el: HTMLElement;
  /** Fija liga + equipo de un lado (null = solo limpia el equipo). */
  setSide(side: Side, pick: CrossPick | null): Promise<void>;
  setDate(date: string): void;
  showWarning(text: string | null): void;
}

export function crossPanel(opts: {
  competition: LeagueInfo;
  leagues: LeagueInfo[];
  onAnalyze: (req: CrossRequest) => void;
}): CrossPanel {
  const domestic = domesticLeagues(opts.leagues);
  const state = loadState(domestic);
  const save = () => store.set(STATE_KEY, JSON.stringify(state));
  const titleId = nextId('cross-title');
  const dateId = nextId('cross-date');

  const warning = h('p', { class: 'notice notice--warn', role: 'status', hidden: true });
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });

  const leagueOptions = () => {
    const groups = new Map<string, LeagueInfo[]>();
    for (const l of domestic) {
      const arr = groups.get(l.country) ?? [];
      arr.push(l);
      groups.set(l.country, arr);
    }
    return [...groups].map(([country, ls]) =>
      h(
        'optgroup',
        { label: country },
        ls.map((l) => h('option', { value: l.id }, `${l.name} · ${tierLabel(l.tier)}`)),
      ),
    );
  };

  const participants = competitionParticipants(opts.competition.id);
  const compShort = opts.competition.name.replace(/^UEFA\s+/i, '');
  const leagueName = (id: string | null) => (id ? (opts.leagues.find((l) => l.id === id)?.name ?? id) : '');
  const pickerOptions: PickerOption[] = (participants ?? []).map((p: Participant) => {
    const ok = !!(p.leagueId && p.dataName && domestic.some((l) => l.id === p.leagueId));
    return {
      value: ok ? pickValue({ leagueId: p.leagueId!, team: p.dataName! }) : `nodata|${p.name}`,
      label: p.name,
      kitTeam: p.dataName ?? p.name,
      group: p.country,
      sublabel: ok ? leagueName(p.leagueId) : 'Sin datos de su liga',
      disabled: !ok,
    };
  });
  const savedPicks = state.picks[opts.competition.id] ?? { home: '', away: '' };
  let mode: Mode = participants ? state.mode : 'leagues';

  interface SideUi {
    league: HTMLSelectElement;
    team: HTMLSelectElement;
    picker: TeamPicker | null;
    compBox: HTMLElement;
    leaguesBox: HTMLElement;
    shirt: HTMLElement;
    token: number;
    el: HTMLElement;
  }

  function buildSide(side: Side): SideUi {
    const lid = nextId(`${side}-league`);
    const tid = nextId(`${side}-team`);
    const league = h('select', { id: lid, class: 'select' }, leagueOptions());
    const team = h('select', { id: tid, class: 'select', required: true });
    const picker = participants
      ? teamPicker({
          label: side === 'home' ? `Equipo local (${compShort})` : `Equipo visitante (${compShort})`,
          placeholder: side === 'home' ? 'Elige local…' : 'Elige visitante…',
          options: pickerOptions,
          value: side === 'home' ? savedPicks.home : savedPicks.away,
          onChange: () => syncState(side),
        })
      : null;
    const compBox = h('div', { class: 'stack', style: 'gap:8px' }, picker?.el ?? null);
    const shirt = h('span', { class: 'cross-side__shirt' });
    const leaguesBox = h(
      'div',
      { class: 'cross-side__leagues' },
      shirt,
      h(
        'div',
        { class: 'stack', style: 'gap:8px;flex:1;min-width:0' },
        h('div', { class: 'field' }, h('label', { for: lid }, 'Liga de origen'), league),
        h('div', { class: 'field' }, h('label', { for: tid }, 'Equipo'), team),
      ),
    );
    const el = h(
      'fieldset',
      { class: `cross-side cross-side--${side}`, style: 'margin:0;min-width:0' },
      h('legend', { class: 'sr-only' }, side === 'home' ? 'Equipo local' : 'Equipo visitante'),
      h('div', { class: 'cross-side__title', 'aria-hidden': 'true' }, side === 'home' ? 'Local' : 'Visitante'),
      compBox,
      leaguesBox,
    );
    return { league, team, picker, compBox, leaguesBox, shirt, token: 0, el };
  }

  const ui: Record<Side, SideUi> = { home: buildSide('home'), away: buildSide('away') };

  function renderShirt(side: Side): void {
    const t = ui[side].team.value;
    replaceChildren(ui[side].shirt, t ? crest(t, 'md') : h('span', { class: 'picker__empty-shirt picker__empty-shirt--lg', 'aria-hidden': 'true' }));
  }

  async function fillTeams(side: Side, wanted: string): Promise<void> {
    const s = ui[side];
    const token = ++s.token;
    const leagueId = s.league.value;
    s.team.disabled = true;
    replaceChildren(s.team, h('option', { value: '' }, 'Cargando equipos…'));
    try {
      const b = await loadLeague(leagueId);
      if (token !== s.token) return;
      const teams = currentTeams(b.data);
      replaceChildren(
        s.team,
        h('option', { value: '' }, side === 'home' ? 'Elige local…' : 'Elige visitante…'),
        teams.map((t) => h('option', { value: t, selected: t === wanted }, t)),
      );
      s.team.disabled = false;
    } catch {
      if (token !== s.token) return;
      replaceChildren(s.team, h('option', { value: '' }, 'No se pudo cargar la liga'));
    }
    renderShirt(side);
  }

  function syncState(side: Side): void {
    if (side === 'home') {
      state.homeLeague = ui.home.league.value;
      state.homeTeam = ui.home.team.value;
    } else {
      state.awayLeague = ui.away.league.value;
      state.awayTeam = ui.away.team.value;
    }
    if (participants) {
      state.picks[opts.competition.id] = { home: ui.home.picker?.value() ?? '', away: ui.away.picker?.value() ?? '' };
      state.mode = mode;
    }
    renderShirt(side);
    save();
  }

  (['home', 'away'] as Side[]).forEach((side) => {
    const s = ui[side];
    s.league.value = side === 'home' ? state.homeLeague : state.awayLeague;
    void fillTeams(side, side === 'home' ? state.homeTeam : state.awayTeam);
    s.league.addEventListener('change', () => {
      syncState(side);
      void fillTeams(side, '');
    });
    s.team.addEventListener('change', () => syncState(side));
  });

  const modeBtns: Partial<Record<Mode, HTMLButtonElement>> = {};
  function setMode(m: Mode): void {
    mode = participants ? m : 'leagues';
    for (const side of ['home', 'away'] as Side[]) {
      ui[side].compBox.hidden = mode !== 'comp';
      ui[side].leaguesBox.hidden = mode !== 'leagues';
    }
    for (const [k, b] of Object.entries(modeBtns)) b?.setAttribute('aria-pressed', k === mode ? 'true' : 'false');
    if (participants) {
      state.mode = mode;
      save();
    }
  }
  const modeSwitch = participants
    ? h(
        'div',
        { class: 'segmented cross-mode', role: 'group', 'aria-label': 'Cómo elegir los equipos' },
        (modeBtns.comp = h('button', { type: 'button', onclick: () => setMode('comp') }, 'Participantes')),
        (modeBtns.leagues = h('button', { type: 'button', onclick: () => setMode('leagues') }, 'Cualquier liga')),
      )
    : null;

  const date = h('input', { id: dateId, class: 'input', type: 'date', required: true });
  date.value = state.date;

  const form = h(
    'form',
    { class: 'stack', novalidate: true },
    modeSwitch,
    ui.home.el,
    h('span', { class: 'cross-vs', 'aria-hidden': 'true' }, 'VS'),
    ui.away.el,
    h('div', { class: 'field' }, h('label', { for: dateId }, 'Fecha'), date),
    warning,
    error,
    h('button', { type: 'submit', class: 'btn btn--primary' }, 'Analizar cruce'),
  );
  setMode(mode);

  const sidePick = (side: Side): CrossPick | null => {
    const s = ui[side];
    if (mode === 'comp' && s.picker) return parsePick(s.picker.value());
    return s.team.value ? { leagueId: s.league.value, team: s.team.value } : null;
  };

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const hp = sidePick('home');
    const ap = sidePick('away');
    let msg = '';
    if (!hp || !ap) msg = 'Elige equipo local y visitante.';
    else if (hp.leagueId === ap.leagueId && hp.team === ap.team) msg = 'El local y el visitante deben ser equipos distintos.';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) msg = 'Indica una fecha válida.';
    if (msg || !hp || !ap) {
      error.textContent = msg;
      error.hidden = false;
      return;
    }
    error.hidden = true;
    state.date = date.value;
    opts.onAnalyze({ home: hp, away: ap, date: date.value, referee: null, fixtureId: null, round: null, manual: true });
  });

  const season = participantsSeason();
  const withoutData = pickerOptions.filter((o) => o.disabled).length;
  const intro = participants
    ? `Elige los equipos de la fase de liga${season ? ` ${season}` : ''}. Se usan los datos de su liga doméstica, ajustados por el nivel de cada liga.` +
      (withoutData ? ` ${withoutData} participantes no tienen datos de su liga y aparecen desactivados.` : '')
    : 'Elige la liga de origen y el equipo de cada lado. Se usan los datos de su liga doméstica, ajustados por el nivel de cada liga.';

  const el = h(
    'section',
    { class: 'card', 'aria-labelledby': titleId },
    h(
      'div',
      { class: 'comp-banner', style: 'margin-bottom:12px' },
      h(
        'div',
        null,
        h('div', { class: 'section-title', style: 'margin:0' }, 'Cruce europeo'),
        h('h2', { class: 'comp-banner__name', id: titleId }, opts.competition.name),
      ),
    ),
    h('p', { class: 'muted small', style: 'margin:0 0 12px' }, intro),
    domestic.length === 0 ? h('p', { class: 'notice' }, 'No hay ligas domésticas con datos.') : form,
  );

  return {
    el,
    async setSide(side, pick) {
      const s = ui[side];
      if (pick && s.picker && pickerOptions.some((o) => o.value === pickValue(pick) && !o.disabled)) {
        s.picker.setValue(pickValue(pick));
        setMode('comp');
      } else if (pick) {
        s.league.value = pick.leagueId;
        await fillTeams(side, pick.team);
        setMode('leagues');
      } else {
        s.team.value = '';
        s.picker?.setValue('');
      }
      syncState(side);
    },
    setDate(d) {
      date.value = d;
      state.date = d;
    },
    showWarning(text) {
      warning.textContent = text ?? '';
      warning.hidden = !text;
    },
  };
}

/** Lista de próximos partidos de la competición europea (si hay datos). */
export function crossFixtureList(fixtures: Fixture[], selectedId: string | null, onPick: (f: Fixture) => void): HTMLElement {
  const titleId = nextId('cross-fixtures');
  const cutoff = Date.now() - 3 * 3600 * 1000;
  const list = fixtures
    .filter((f) => {
      const t = new Date(f.date).getTime();
      return Number.isNaN(t) || t >= cutoff;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return h(
    'section',
    { class: 'card', 'aria-labelledby': titleId },
    h('h2', { class: 'section-title', id: titleId }, 'Próximos partidos'),
    list.length === 0
      ? h('p', { class: 'notice' }, 'No hay partidos próximos publicados. Usa el cruce manual de arriba.')
      : h(
          'ul',
          { class: 'fixture-list' },
          list.map((f) =>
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
                  onclick: () => onPick(f),
                },
                h('span', { class: 'fixture-btn__teams' }, crest(f.home, 'xs'), h('span', null, `${f.home} – ${f.away}`), crest(f.away, 'xs')),
                h('span', { class: 'fixture-btn__date' }, fmtDate(f.date) + (f.round ? ` · ${f.round}` : '')),
              ),
            ),
          ),
        ),
  );
}
