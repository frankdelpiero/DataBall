/**
 * Catálogo de ligas. Lo usan ingest-csv, ingest-api y build-dataset.
 *
 * - apiFootballId: id de liga en API-Football v3. Los marcados con "// verificar"
 *   no se han podido contrastar con la documentación en vivo.
 * - csvCode: fichero "main" de football-data.co.uk (con córners, tarjetas, faltas, tiros).
 * - csvExtraCode: fichero "extra" de football-data.co.uk (https://www.football-data.co.uk/new/{CODE}.csv),
 *   solo resultados (sin córners ni tarjetas). No forma parte de LeagueInfo; build-dataset no lo publica.
 * - calendarYear: true si la temporada es de año natural (MLS, Brasil…). En API-Football la
 *   temporada es siempre el año de inicio.
 */
import type { LeagueInfo } from '../src/types';

export type CatalogLeague = Omit<LeagueInfo, 'matchCount' | 'fixtureCount' | 'updatedAt'> & {
  csvExtraCode?: string | null;
  calendarYear?: boolean;
};

export const LEAGUES: CatalogLeague[] = [
  // ---------- España ----------
  { id: 'esp-1', name: 'LaLiga', country: 'España', countryCode: 'es', tier: 1, apiFootballId: 140, csvCode: 'SP1' },
  { id: 'esp-2', name: 'LaLiga 2', country: 'España', countryCode: 'es', tier: 2, apiFootballId: 141, csvCode: 'SP2' },
  { id: 'esp-3a', name: 'Primera RFEF (Grupo 1)', country: 'España', countryCode: 'es', tier: 3, apiFootballId: 435, csvCode: null }, // verificar
  { id: 'esp-3b', name: 'Primera RFEF (Grupo 2)', country: 'España', countryCode: 'es', tier: 3, apiFootballId: 436, csvCode: null }, // verificar

  // ---------- Inglaterra ----------
  { id: 'eng-1', name: 'Premier League', country: 'Inglaterra', countryCode: 'gb', tier: 1, apiFootballId: 39, csvCode: 'E0' },
  { id: 'eng-2', name: 'Championship', country: 'Inglaterra', countryCode: 'gb', tier: 2, apiFootballId: 40, csvCode: 'E1' },
  { id: 'eng-3', name: 'League One', country: 'Inglaterra', countryCode: 'gb', tier: 3, apiFootballId: 41, csvCode: 'E2' },
  { id: 'eng-4', name: 'League Two', country: 'Inglaterra', countryCode: 'gb', tier: 4, apiFootballId: 42, csvCode: 'E3' },
  { id: 'eng-5', name: 'National League', country: 'Inglaterra', countryCode: 'gb', tier: 5, apiFootballId: 43, csvCode: 'EC' },

  // ---------- Italia ----------
  { id: 'ita-1', name: 'Serie A', country: 'Italia', countryCode: 'it', tier: 1, apiFootballId: 135, csvCode: 'I1' },
  { id: 'ita-2', name: 'Serie B', country: 'Italia', countryCode: 'it', tier: 2, apiFootballId: 136, csvCode: 'I2' },

  // ---------- Alemania ----------
  { id: 'ger-1', name: 'Bundesliga', country: 'Alemania', countryCode: 'de', tier: 1, apiFootballId: 78, csvCode: 'D1' },
  { id: 'ger-2', name: '2. Bundesliga', country: 'Alemania', countryCode: 'de', tier: 2, apiFootballId: 79, csvCode: 'D2' },
  { id: 'ger-3', name: '3. Liga', country: 'Alemania', countryCode: 'de', tier: 3, apiFootballId: 80, csvCode: null },

  // ---------- Francia ----------
  { id: 'fra-1', name: 'Ligue 1', country: 'Francia', countryCode: 'fr', tier: 1, apiFootballId: 61, csvCode: 'F1' },
  { id: 'fra-2', name: 'Ligue 2', country: 'Francia', countryCode: 'fr', tier: 2, apiFootballId: 62, csvCode: 'F2' },

  // ---------- Resto de Europa (main de football-data) ----------
  { id: 'ned-1', name: 'Eredivisie', country: 'Países Bajos', countryCode: 'nl', tier: 1, apiFootballId: 88, csvCode: 'N1' },
  { id: 'ned-2', name: 'Eerste Divisie', country: 'Países Bajos', countryCode: 'nl', tier: 2, apiFootballId: 89, csvCode: null },
  { id: 'por-1', name: 'Liga Portugal', country: 'Portugal', countryCode: 'pt', tier: 1, apiFootballId: 94, csvCode: 'P1' },
  { id: 'por-2', name: 'Liga Portugal 2', country: 'Portugal', countryCode: 'pt', tier: 2, apiFootballId: 95, csvCode: null },
  { id: 'bel-1', name: 'Pro League', country: 'Bélgica', countryCode: 'be', tier: 1, apiFootballId: 144, csvCode: 'B1' },
  { id: 'sco-1', name: 'Premiership', country: 'Escocia', countryCode: 'gb', tier: 1, apiFootballId: 179, csvCode: 'SC0' },
  { id: 'sco-2', name: 'Championship', country: 'Escocia', countryCode: 'gb', tier: 2, apiFootballId: 180, csvCode: 'SC1' },
  { id: 'sco-3', name: 'League One', country: 'Escocia', countryCode: 'gb', tier: 3, apiFootballId: 183, csvCode: 'SC2' },
  { id: 'sco-4', name: 'League Two', country: 'Escocia', countryCode: 'gb', tier: 4, apiFootballId: 184, csvCode: 'SC3' },
  { id: 'tur-1', name: 'Süper Lig', country: 'Turquía', countryCode: 'tr', tier: 1, apiFootballId: 203, csvCode: 'T1' },
  { id: 'gre-1', name: 'Super League', country: 'Grecia', countryCode: 'gr', tier: 1, apiFootballId: 197, csvCode: 'G1' },

  // ---------- Resto de Europa (extra de football-data o solo API) ----------
  { id: 'aut-1', name: 'Bundesliga', country: 'Austria', countryCode: 'at', tier: 1, apiFootballId: 218, csvCode: null, csvExtraCode: 'AUT' },
  { id: 'sui-1', name: 'Super League', country: 'Suiza', countryCode: 'ch', tier: 1, apiFootballId: 207, csvCode: null, csvExtraCode: 'SWZ' },
  { id: 'den-1', name: 'Superliga', country: 'Dinamarca', countryCode: 'dk', tier: 1, apiFootballId: 119, csvCode: null, csvExtraCode: 'DNK' },
  { id: 'nor-1', name: 'Eliteserien', country: 'Noruega', countryCode: 'no', tier: 1, apiFootballId: 103, csvCode: null, csvExtraCode: 'NOR', calendarYear: true },
  { id: 'swe-1', name: 'Allsvenskan', country: 'Suecia', countryCode: 'se', tier: 1, apiFootballId: 113, csvCode: null, csvExtraCode: 'SWE', calendarYear: true },
  { id: 'pol-1', name: 'Ekstraklasa', country: 'Polonia', countryCode: 'pl', tier: 1, apiFootballId: 106, csvCode: null, csvExtraCode: 'POL' },
  { id: 'cze-1', name: 'Chance Liga', country: 'Chequia', countryCode: 'cz', tier: 1, apiFootballId: 345, csvCode: null },
  { id: 'cro-1', name: 'HNL', country: 'Croacia', countryCode: 'hr', tier: 1, apiFootballId: 210, csvCode: null },
  { id: 'rou-1', name: 'SuperLiga', country: 'Rumanía', countryCode: 'ro', tier: 1, apiFootballId: 283, csvCode: null, csvExtraCode: 'ROU' },
  { id: 'irl-1', name: 'Premier Division', country: 'Irlanda', countryCode: 'ie', tier: 1, apiFootballId: 357, csvCode: null, csvExtraCode: 'IRL', calendarYear: true },
  { id: 'fin-1', name: 'Veikkausliiga', country: 'Finlandia', countryCode: 'fi', tier: 1, apiFootballId: 244, csvCode: null, csvExtraCode: 'FIN', calendarYear: true },
  { id: 'rus-1', name: 'Premier League', country: 'Rusia', countryCode: 'ru', tier: 1, apiFootballId: 235, csvCode: null, csvExtraCode: 'RUS' },

  // ---------- UEFA ----------
  { id: 'uefa-cl', name: 'Champions League', country: 'Europa', countryCode: 'eu', tier: 0, apiFootballId: 2, csvCode: null },
  { id: 'uefa-el', name: 'Europa League', country: 'Europa', countryCode: 'eu', tier: 0, apiFootballId: 3, csvCode: null },
  { id: 'uefa-ecl', name: 'Conference League', country: 'Europa', countryCode: 'eu', tier: 0, apiFootballId: 848, csvCode: null },

  // ---------- América ----------
  { id: 'usa-1', name: 'MLS', country: 'Estados Unidos', countryCode: 'us', tier: 1, apiFootballId: 253, csvCode: null, csvExtraCode: 'USA', calendarYear: true },
  { id: 'mex-1', name: 'Liga MX', country: 'México', countryCode: 'mx', tier: 1, apiFootballId: 262, csvCode: null, csvExtraCode: 'MEX' },
  { id: 'bra-1', name: 'Brasileirão Série A', country: 'Brasil', countryCode: 'br', tier: 1, apiFootballId: 71, csvCode: null, csvExtraCode: 'BRA', calendarYear: true },
  { id: 'bra-2', name: 'Brasileirão Série B', country: 'Brasil', countryCode: 'br', tier: 2, apiFootballId: 72, csvCode: null, calendarYear: true },
  { id: 'arg-1', name: 'Liga Profesional', country: 'Argentina', countryCode: 'ar', tier: 1, apiFootballId: 128, csvCode: null, csvExtraCode: 'ARG', calendarYear: true },
  { id: 'col-1', name: 'Primera A', country: 'Colombia', countryCode: 'co', tier: 1, apiFootballId: 239, csvCode: null, calendarYear: true },
  { id: 'chi-1', name: 'Primera División', country: 'Chile', countryCode: 'cl', tier: 1, apiFootballId: 265, csvCode: null, calendarYear: true },

  // ---------- Asia / Oceanía ----------
  // J1 pasó a calendario otoño-primavera desde 2026-27 (football-data ya la etiqueta "2026/2027").
  { id: 'jpn-1', name: 'J1 League', country: 'Japón', countryCode: 'jp', tier: 1, apiFootballId: 98, csvCode: null, csvExtraCode: 'JPN' },
  { id: 'kor-1', name: 'K League 1', country: 'Corea del Sur', countryCode: 'kr', tier: 1, apiFootballId: 292, csvCode: null, calendarYear: true },
  { id: 'sau-1', name: 'Saudi Pro League', country: 'Arabia Saudí', countryCode: 'sa', tier: 1, apiFootballId: 307, csvCode: null },
  { id: 'aus-1', name: 'A-League', country: 'Australia', countryCode: 'au', tier: 1, apiFootballId: 188, csvCode: null },
  { id: 'chn-1', name: 'Super League', country: 'China', countryCode: 'cn', tier: 1, apiFootballId: 169, csvCode: null, csvExtraCode: 'CHN', calendarYear: true },
];

/** Año de inicio de la temporada en curso para una fecha dada (julio como corte). */
export function splitSeasonStart(now = new Date()): number {
  return now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

/** Temporada API-Football (año de inicio) de la liga en curso. */
export function apiSeason(league: CatalogLeague, now = new Date()): number {
  return league.calendarYear ? now.getUTCFullYear() : splitSeasonStart(now);
}

/** Etiqueta de temporada para Match.season: "2026-27" o "2026". */
export function seasonLabel(league: CatalogLeague, startYear: number): string {
  if (league.calendarYear) return String(startYear);
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

/** Código football-data "2627" para el año de inicio 2026. */
export function csvSeasonCode(startYear: number): string {
  return `${String(startYear % 100).padStart(2, '0')}${String((startYear + 1) % 100).padStart(2, '0')}`;
}
