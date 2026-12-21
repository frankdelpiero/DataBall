/** Tablas compartidas para las fuentes de ESPN (análisis de datos y resultados de pronósticos). */

/**
 * Liga del catálogo → código de ESPN. Las demás no tienen análisis porque les falta alguna fuente:
 * xG por partido (CSV) o estadísticas de equipos y jugadores (ESPN).
 */
export const ESPN: Record<string, string> = {
  'esp-1': 'esp.1', 'eng-1': 'eng.1', 'ita-1': 'ita.1', 'ger-1': 'ger.1', 'fra-1': 'fra.1', 'ned-1': 'ned.1',
  'por-1': 'por.1', 'eng-2': 'eng.2', 'esp-2': 'esp.2', 'bel-1': 'bel.1', 'tur-1': 'tur.1', 'sco-1': 'sco.1',
  'ita-2': 'ita.2', 'ger-2': 'ger.2', 'fra-2': 'fra.2', 'eng-3': 'eng.3', 'eng-4': 'eng.4', 'gre-1': 'gre.1',
};

/** Nombres de ESPN que no resuelven TEAM_ALIASES ni la similitud. */
export const ESPN_ALIASES: Record<string, string> = {
  Internazionale: 'Inter', 'FC Cologne': 'FC Koln', 'Paris Saint-Germain': 'Paris SG', 'Stade Rennais': 'Rennes',
  Deportivo: 'La Coruna', 'RC Celta Fortuna': 'Celta B', Braga: 'Sp Braga', 'Vitória de Guimaraes': 'Guimaraes',
  'Sint-Truidense': 'St Truiden', 'Waasland-Beveren': 'Beveren', 'Union St.-Gilloise': 'St. Gilloise',
  'Zulte-Waregem': 'Waregem', 'Man Utd': 'Man United', Spurs: 'Tottenham',
  'Cercle Brugge KSV': 'Cercle Brugge', 'Heart of Midlothian': 'Hearts',
};
