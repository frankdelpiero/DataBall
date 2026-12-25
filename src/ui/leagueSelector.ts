/** Selector de liga en una línea: lista con buscador, agrupada por país. */
import type { AnalysisInfo, LeagueInfo } from '../types';
import { COVERAGE } from './coverage';
import { teamPicker } from './teamPicker';

/** Competición continental (Champions, Europa League, Conference). */
export function isEuropean(l: Pick<LeagueInfo, 'id' | 'countryCode'>): boolean {
  return l.countryCode === 'eu' || l.id.startsWith('uefa-');
}

const EUROPE = 'Competiciones europeas';
const EURO_ORDER = ['uefa-cl', 'uefa-el', 'uefa-ecl'];
/** Lo más consultado, arriba; el resto de países, por orden alfabético. */
const FIRST = [EUROPE, 'España', 'Inglaterra', 'Italia', 'Alemania', 'Francia'];

export interface LeagueSelector {
  el: HTMLElement;
  setValue(id: string): void;
}

export function leagueSelector(
  leagues: LeagueInfo[],
  initial: string | null,
  analysis: Map<string, AnalysisInfo>,
  onChange: (id: string) => void,
): LeagueSelector {
  const groupOf = (l: LeagueInfo) => (isEuropean(l) ? EUROPE : l.country);
  const place = (list: string[], v: string) => (list.indexOf(v) + 1 || list.length + 1);
  const usable = (l: LeagueInfo) => isEuropean(l) || l.matchCount > 0;
  const repeated = (l: LeagueInfo) => leagues.some((x) => x !== l && x.name === l.name && usable(x));

  const options = leagues
    .filter(usable)
    .sort(
      (a, b) =>
        place(FIRST, groupOf(a)) - place(FIRST, groupOf(b)) ||
        groupOf(a).localeCompare(groupOf(b), 'es') ||
        place(EURO_ORDER, a.id) - place(EURO_ORDER, b.id) ||
        a.tier - b.tier ||
        a.name.localeCompare(b.name, 'es'),
    )
    .map((l) => ({
      value: l.id,
      // Dos «Bundesliga» y varias «Super League»: el país las distingue también con la lista cerrada
      label: repeated(l) ? `${l.name} (${l.country})` : l.name,
      group: groupOf(l),
      sublabel: isEuropean(l) ? undefined : COVERAGE[analysis.get(l.id)?.level ?? 'no'].text,
    }));

  const { el, setValue } = teamPicker({
    label: 'Liga',
    placeholder: 'Elige una liga…',
    search: 'Buscar liga o país…',
    none: 'Ninguna liga coincide.',
    options,
    value: initial ?? '',
    onChange,
  });
  return { el, setValue };
}
