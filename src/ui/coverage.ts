/** Qué ofrece el análisis de datos en cada liga. */
import type { AnalysisLevel } from '../types';

export const COVERAGE: Record<AnalysisLevel | 'no', { text: string; detail: string }> = {
  completo: { text: 'Análisis completo', detail: 'Todas las métricas de equipos, jugadores y partidos.' },
  parcial: { text: 'Análisis parcial', detail: 'La fuente no publica intercepciones, duelos, centros ni otras métricas avanzadas de esta liga.' },
  no: { text: 'Solo pronósticos', detail: 'Faltan xG por partido o estadísticas de jugadores en nuestras fuentes.' },
};
