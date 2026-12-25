/** Selección del modo europeo: cruce entre equipos de ligas distintas. */
import type { LeagueInfo } from '../types';
import { h, nextId, replaceChildren, store } from './dom';
import { loadLeague } from './data';
import { todayLocal } from './format';
import { currentTeams } from './leaguePanel';
import { isEuropean } from './leagueSelector';
import { competitionParticipants, participantsSeason, type Participant } from './kits';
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
  return l ? `${l.name}, ${l.country}` : null;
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

/* --------------------------------- Panel --------------------------------- */

export interface CrossPanel {
  el: HTMLElement;
  /** Explicación del modo, para la portada de la competición. */
  intro: string;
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
  const dateId = nextId('cross-date');

  const warning = h('p', { class: 'notice', role: 'status', hidden: true });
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
        ls.map((l) => h('option', { value: l.id }, l.name)),
      ),
    );
  };

  const participants = competitionParticipants(opts.competition.id);
  const leagueName = (id: string | null) => (id ? (opts.leagues.find((l) => l.id === id)?.name ?? id) : '');
  const pickerOptions: PickerOption[] = (participants ?? []).map((p: Participant) => {
    const ok = !!(p.leagueId && p.dataName && domestic.some((l) => l.id === p.leagueId));
    return {
      value: ok ? pickValue({ leagueId: p.leagueId!, team: p.dataName! }) : `nodata|${p.name}`,
      label: p.dataName ?? p.name,
      keywords: p.name,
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
          label: side === 'home' ? 'Local' : 'Visitante',
          placeholder: side === 'home' ? 'Elige local…' : 'Elige visitante…',
          options: pickerOptions,
          value: side === 'home' ? savedPicks.home : savedPicks.away,
          onChange: () => syncState(side),
        })
      : null;
    const compBox = h('div', null, picker?.el ?? null);
    const leaguesBox = h(
      'div',
      { class: 'side__leagues' },
      h('div', { class: 'field' }, h('label', { for: lid }, side === 'home' ? 'Liga del local' : 'Liga del visitante'), league),
      h('div', { class: 'field' }, h('label', { for: tid }, side === 'home' ? 'Local' : 'Visitante'), team),
    );
    const el = h('fieldset', { class: 'side' }, h('legend', { class: 'sr-only' }, side === 'home' ? 'Equipo local' : 'Equipo visitante'), compBox, leaguesBox);
    return { league, team, picker, compBox, leaguesBox, token: 0, el };
  }

  const ui: Record<Side, SideUi> = { home: buildSide('home'), away: buildSide('away') };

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
        { class: 'segmented', role: 'group', 'aria-label': 'Cómo elegir los equipos' },
        (modeBtns.comp = h('button', { type: 'button', onclick: () => setMode('comp') }, 'Participantes')),
        (modeBtns.leagues = h('button', { type: 'button', onclick: () => setMode('leagues') }, 'Cualquier liga')),
      )
    : null;

  const date = h('input', { id: dateId, class: 'input', type: 'date', required: true });
  date.value = state.date;

  const form = h(
    'form',
    { class: 'match-form', novalidate: true },
    ui.home.el,
    ui.away.el,
    h('div', { class: 'field field--date' }, h('label', { for: dateId }, 'Fecha'), date),
    h('button', { type: 'submit', class: 'btn btn--primary' }, 'Analizar'),
    h('div', { class: 'match-form__more' }, modeSwitch, warning, error),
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
  const intro =
    (participants ? `Participantes de la fase de liga${season ? ` ${season}` : ''}, o equipos de cualquier liga. ` : 'Elige la liga y el equipo de cada lado. ') +
    'El pronóstico usa los datos de su liga nacional, ajustados por el nivel de cada liga.' +
    (withoutData ? ` ${withoutData} participantes no tienen datos de su liga y no se pueden elegir.` : '');

  const el = domestic.length ? form : h('p', { class: 'notice' }, 'No hay ligas nacionales con datos.');

  return {
    el,
    intro,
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
