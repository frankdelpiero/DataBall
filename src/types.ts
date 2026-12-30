/**
 * CONTRATO COMPARTIDO — lo usan scripts de ingesta, modelo e interfaz.
 * No cambiar nombres de campos sin actualizar las tres capas.
 */

/** Entrada del catálogo de ligas (public/data/leagues.json). */
export interface LeagueInfo {
  /** Identificador interno estable, en minúsculas: "esp-1", "eng-2", "bra-1"… */
  id: string;
  name: string;
  country: string;
  /** Código ISO-3166 alfa-2 en minúsculas (o "eu" para competiciones UEFA). */
  countryCode: string;
  /** 1 = primera división, 2 = segunda… 0 = copa/competición continental. */
  tier: number;
  /** Id de liga en API-Football (null si no existe). */
  apiFootballId: number | null;
  /** Código de fichero de football-data.co.uk ("SP1", "E0"…) o null. */
  csvCode: string | null;
  /** Partidos jugados disponibles en el dataset (lo rellena build-dataset). */
  matchCount: number;
  /** Próximos partidos disponibles. */
  fixtureCount: number;
  /** Fecha ISO de la última actualización de los datos de esta liga. */
  updatedAt: string | null;
}

/** Partido jugado con estadísticas. Campos null = dato no disponible en la fuente. */
export interface Match {
  id: string;
  /** Fecha ISO "YYYY-MM-DD" (o con hora). */
  date: string;
  /** Temporada, p. ej. "2025-26" o "2026" en ligas de año natural. */
  season: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  homeCorners: number | null;
  awayCorners: number | null;
  homeYellow: number | null;
  awayYellow: number | null;
  homeRed: number | null;
  awayRed: number | null;
  homeFouls: number | null;
  awayFouls: number | null;
  homeShots: number | null;
  awayShots: number | null;
  /** Tiros a puerta; el modelo de goles los combina con los goles. Ausente en algunas fuentes. */
  homeShotsOnTarget?: number | null;
  awayShotsOnTarget?: number | null;
  referee: string | null;
  /**
   * Cuotas medias de cierre de football-data.co.uk (de apertura si no hay de cierre).
   * Solo como referencia para el backtest: el modelo no las usa. Ausente en otras fuentes.
   */
  odds?: MatchOdds | null;
}

/** Cuotas decimales 1X2 y más/menos de 2,5 goles. */
export interface MatchOdds {
  h: number;
  d: number;
  a: number;
  o25: number | null;
  u25: number | null;
}

/** Partido por jugar. */
export interface Fixture {
  id: string;
  /** Fecha ISO con hora (UTC). */
  date: string;
  home: string;
  away: string;
  referee: string | null;
  round: string | null;
}

/** Fichero public/data/leagues/{id}.json */
export interface LeagueData {
  league: LeagueInfo;
  /** Ordenados por fecha ascendente. Nombres de equipo ya normalizados (iguales en matches y fixtures). */
  matches: Match[];
  fixtures: Fixture[];
}

/** Ficha de estilo de juego: public/data/styles/{leagueId}.json → StyleFile */
export interface StyleCard {
  /** Nombre del equipo tal y como aparece en Match.home/away (normalizado). */
  team: string;
  /** Sistema habitual, p. ej. "4-3-3". */
  formation: string;
  /** Resumen de 2-3 frases en español. */
  summary: string;
  /** Escalas 1 (muy bajo) a 5 (muy alto). */
  possession: 1 | 2 | 3 | 4 | 5;
  pressing: 1 | 2 | 3 | 4 | 5;
  directness: 1 | 2 | 3 | 4 | 5;
  setPieces: 1 | 2 | 3 | 4 | 5;
  /** Agresividad / faltas / tarjetas. */
  aggression: 1 | 2 | 3 | 4 | 5;
  /** Uso de bandas y centros (relacionado con córners). */
  wingPlay: 1 | 2 | 3 | 4 | 5;
  /** Diferencias observadas como local. */
  homeNotes: string;
  /** Diferencias observadas como visitante. */
  awayNotes: string;
  /** Entrenador actual. */
  coach: string | null;
  sources: { title: string; url: string; outlet: string; date: string | null }[];
  updatedAt: string;
}

export interface StyleFile {
  leagueId: string;
  teams: StyleCard[];
}

/* ---------- Análisis de datos (public/data/analysis) ---------- */

/** 'completo' = con intercepciones y métricas avanzadas; 'parcial' = la fuente no las publica en esa liga. */
export type AnalysisLevel = 'completo' | 'parcial';

/** Entrada de public/data/analysis/index.json: solo aparecen las ligas con análisis. */
export interface AnalysisInfo {
  leagueId: string;
  level: AnalysisLevel;
  season: string;
  /** Fecha del último partido incluido. */
  until: string;
  updatedAt: string;
}

/** Totales de la temporada. Clave ausente = la fuente no publica ese dato. Claves en scripts/ingest-analysis.ts. */
export type Stats = Record<string, number | undefined>;

export interface AnalysisTeam {
  /** Igual que en Match.home/away. */
  name: string;
  rank: number;
  points: number;
  stats: Stats;
}

export interface AnalysisPlayer {
  id: string;
  name: string;
  /** Equipo actual (igual que AnalysisTeam.name). */
  team: string;
  position: 'POR' | 'DEF' | 'CEN' | 'DEL';
  stats: Stats;
}

/** Par [local, visitante]; null si falta el dato. */
export type Pair = [number | null, number | null];

export interface AnalysisMatch {
  date: string;
  home: string;
  away: string;
  goals: [number, number];
  halfTime: Pair;
  xg: Pair;
  shots: Pair;
  onTarget: Pair;
  corners: Pair;
  fouls: Pair;
  yellow: Pair;
  red: Pair;
}

/** Fichero public/data/analysis/{leagueId}.json */
export interface AnalysisData extends AnalysisInfo {
  teams: AnalysisTeam[];
  players: AnalysisPlayer[];
  matches: AnalysisMatch[];
}

/* ---------- Salidas del modelo (src/model) ---------- */

export type Venue = 'home' | 'away' | 'all';

/** Estadísticas agregadas de un equipo en un contexto (casa / fuera / total). */
export interface TeamSplit {
  team: string;
  venue: Venue;
  played: number;
  goalsFor: number;
  goalsAgainst: number;
  cornersFor: number | null;
  cornersAgainst: number | null;
  yellowFor: number | null;
  yellowAgainst: number | null;
  /** Medias por partido. */
  avgGoalsFor: number;
  avgGoalsAgainst: number;
  avgCornersFor: number | null;
  avgCornersAgainst: number | null;
  avgYellowFor: number | null;
  avgYellowAgainst: number | null;
  wins: number;
  draws: number;
  losses: number;
}

/** % histórico de partidos que superaron una línea (estilo AdamChoi). */
export interface HitRate {
  line: number;
  hits: number;
  total: number;
  /** hits/total, o null si total = 0. */
  rate: number | null;
}

export interface MarketLine {
  line: number;
  /** Probabilidad del modelo de Over. */
  pOver: number;
  /** Histórico del local jugando EN CASA (últimos N y temporada). */
  homeHistory: { last5: HitRate; last10: HitRate; season: HitRate };
  /** Histórico del visitante jugando FUERA. */
  awayHistory: { last5: HitRate; last10: HitRate; season: HitRate };
}

export interface Prediction {
  home: string;
  away: string;
  /** Goles esperados. */
  lambdaHome: number;
  lambdaAway: number;
  pHome: number;
  pDraw: number;
  pAway: number;
  pBtts: number;
  /** Marcadores más probables. */
  topScores: { home: number; away: number; p: number }[];
  goals: MarketLine[]; // GOAL_LINES (1.5 … 4.5)
  corners: MarketLine[] | null; // CORNER_LINES (7.5 … 11.5)
  cards: MarketLine[] | null; // CARD_LINES (1.5 … 6.5, amarillas totales)
  expectedCorners: { home: number; away: number; total: number } | null;
  expectedYellow: { home: number; away: number; total: number } | null;
  /** Factor multiplicativo de árbitro aplicado a tarjetas (1 = neutro). */
  refereeFactor: number | null;
  splits: {
    homeAtHome: TeamSplit;
    awayAway: TeamSplit;
    homeAll: TeamSplit;
    awayAll: TeamSplit;
  };
  /** 'alta' ≥ 10 partidos en el split relevante de ambos equipos, 'media' ≥ 5, 'baja' resto. */
  reliability: 'alta' | 'media' | 'baja';
}

/** Líneas calculadas por defecto (las mismas que usa el criterio de recomendación). */
export const GOAL_LINES = [1.5, 2.5, 3.5, 4.5] as const;
export const CORNER_LINES = [7.5, 8.5, 9.5, 10.5, 11.5] as const;
export const CARD_LINES = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5] as const;
