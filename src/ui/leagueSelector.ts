/** Selector de liga agrupado por país, con buscador de texto. Competiciones europeas arriba y siempre habilitadas. */
import type { AnalysisInfo, LeagueInfo } from '../types';
import { h, nextId, replaceChildren } from './dom';
import { tierLabel } from './format';
import { COVERAGE } from './analysis/shared';

function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Competición continental (Champions, Europa League, Conference). */
export function isEuropean(l: Pick<LeagueInfo, 'id' | 'countryCode'>): boolean {
  return l.countryCode === 'eu' || l.id.startsWith('uefa-');
}

const EURO_ORDER = ['uefa-cl', 'uefa-el', 'uefa-ecl'];
const EURO_SHORT: Record<string, string> = { 'uefa-cl': 'Champions', 'uefa-el': 'Europa League', 'uefa-ecl': 'Conference' };

export interface LeagueSelector {
  el: HTMLElement;
  setValue(id: string | null): void;
}

export function leagueSelector(
  leagues: LeagueInfo[],
  initial: string | null,
  analysis: Map<string, AnalysisInfo>,
  onChange: (id: string) => void,
): LeagueSelector {
  const searchId = nextId('league-search');
  const selectId = nextId('league-select');
  const search = h('input', {
    id: searchId,
    class: 'input',
    type: 'search',
    placeholder: 'Buscar liga o país…',
    autocomplete: 'off',
  });
  const select = h('select', { id: selectId, class: 'select' });
  /** Indica si la liga elegida tiene análisis de datos. */
  const coverage = h('p', { class: 'coverage-line', role: 'status' });
  let current = initial;

  const euroRank = (l: LeagueInfo) => {
    const i = EURO_ORDER.indexOf(l.id);
    return i < 0 ? EURO_ORDER.length : i;
  };
  // Competiciones europeas primero; después países ordenados.
  const sorted = [...leagues].sort((a, b) => {
    const ua = isEuropean(a) ? 0 : 1;
    const ub = isEuropean(b) ? 0 : 1;
    if (ua !== ub) return ua - ub;
    if (ua === 0) return euroRank(a) - euroRank(b) || a.name.localeCompare(b.name, 'es');
    return a.country.localeCompare(b.country, 'es') || (a.tier || 99) - (b.tier || 99) || a.name.localeCompare(b.name, 'es');
  });
  const euros = sorted.filter(isEuropean);

  const chips = euros.map((l) =>
    h(
      'button',
      {
        type: 'button',
        class: 'euro-chip',
        'data-league': l.id,
        'aria-pressed': 'false',
        title: `${l.name}: cruce entre equipos de distintas ligas`,
        onclick: () => {
          if (current === l.id) return;
          current = l.id;
          render();
          onChange(l.id);
        },
      },
      EURO_SHORT[l.id] ?? l.name,
    ),
  );

  function render(): void {
    const q = norm(search.value.trim());
    const matches = sorted.filter((l) => !q || norm(`${l.name} ${l.country}`).includes(q));
    while (select.firstChild) select.removeChild(select.firstChild);

    const hasCurrent = matches.some((l) => l.id === current);
    if (!hasCurrent) {
      select.appendChild(h('option', { value: '', disabled: true, selected: true }, matches.length ? 'Elige una liga…' : 'Sin resultados'));
    }
    const groups = new Map<string, LeagueInfo[]>();
    for (const l of matches) {
      const key = isEuropean(l) ? 'Competiciones europeas' : l.country;
      const arr = groups.get(key) ?? [];
      arr.push(l);
      groups.set(key, arr);
    }
    for (const [group, ls] of groups) {
      const og = h('optgroup', { label: group === 'Competiciones europeas' ? 'Competiciones europeas' : group });
      for (const l of ls) {
        const euro = isEuropean(l);
        const noData = !euro && l.matchCount === 0;
        const text = euro
          ? `${l.name} · cruce entre ligas`
          : `${l.name} · ${tierLabel(l.tier)}${noData ? ' — sin datos todavía' : ` · ${COVERAGE[analysis.get(l.id)?.level ?? 'no'].text.toLowerCase()}`}`;
        og.appendChild(h('option', { value: l.id, disabled: noData, selected: l.id === current }, text));
      }
      select.appendChild(og);
    }
    for (const c of chips) c.setAttribute('aria-pressed', c.dataset.league === current ? 'true' : 'false');

    const info = leagues.find((l) => l.id === current);
    if (!info) replaceChildren(coverage);
    else if (isEuropean(info)) replaceChildren(coverage, 'Análisis de datos disponible si las ligas de los dos equipos lo tienen.');
    else {
      const c = COVERAGE[analysis.get(info.id)?.level ?? 'no'];
      replaceChildren(coverage, h('span', { class: c.badge }, c.text), h('span', null, c.detail));
    }
  }

  search.addEventListener('input', render);
  select.addEventListener('change', () => {
    if (!select.value) return;
    current = select.value;
    render();
    onChange(current);
  });
  render();

  const el = h(
    'section',
    { class: 'card', 'aria-labelledby': `${selectId}-title` },
    h('h2', { class: 'section-title', id: `${selectId}-title` }, 'Liga o competición'),
    chips.length ? h('div', { class: 'euro-chips', role: 'group', 'aria-label': 'Competiciones europeas' }, chips) : null,
    h('div', { class: 'field league-search' }, h('label', { for: searchId, class: 'sr-only' }, 'Buscar liga'), search),
    h('div', { class: 'field' }, h('label', { for: selectId, class: 'sr-only' }, 'Liga'), select),
    coverage,
  );
  return {
    el,
    setValue(id) {
      current = id;
      render();
    },
  };
}
