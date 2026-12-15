/**
 * Normalización de nombres de equipo: API-Football → football-data.co.uk.
 *
 * TEAM_ALIASES cubre los casos en que el nombre difiere y la similitud no basta.
 * resolveTeamName() aplica alias → coincidencia exacta normalizada → similitud.
 */

export const TEAM_ALIASES: Record<string, string> = {
  // España
  'Athletic Club': 'Ath Bilbao',
  'Atletico Madrid': 'Ath Madrid',
  'Real Betis': 'Betis',
  'Celta Vigo': 'Celta',
  Espanyol: 'Espanol',
  'Deportivo La Coruna': 'La Coruna',
  'Real Sociedad': 'Sociedad',
  'Rayo Vallecano': 'Vallecano',
  'Racing Santander': 'Santander',
  'Real Oviedo': 'Oviedo',
  'Sporting Gijon': 'Sp Gijon',
  'Real Sociedad II': 'Sociedad B',
  'Real Sociedad B': 'Sociedad B',
  'Celta Vigo II': 'Celta B',
  'Celta Fortuna': 'Celta B',
  'Real Valladolid': 'Valladolid',
  'Real Zaragoza': 'Zaragoza',
  'AD Ceuta FC': 'Ceuta',
  'UD Almeria': 'Almeria',
  'FC Andorra': 'Andorra',
  'Granada CF': 'Granada',
  // Inglaterra
  'Manchester United': 'Man United',
  'Manchester City': 'Man City',
  'Nottingham Forest': "Nott'm Forest",
  'Sheffield Utd': 'Sheffield United',
  'Sheffield Wednesday': 'Sheffield Weds',
  'Queens Park Rangers': 'QPR',
  Peterborough: 'Peterboro',
  'Peterborough United': 'Peterboro',
  'MK Dons': 'Milton Keynes Dons',
  'Hull City': 'Hull',
  'Stoke City': 'Stoke',
  'Oxford United': 'Oxford',
  'Cambridge United': 'Cambridge',
  'Mansfield Town': 'Mansfield',
  'Stockport County': 'Stockport',
  'Wolverhampton Wanderers': 'Wolves',
  'Tottenham Hotspur': 'Tottenham',
  'West Ham United': 'West Ham',
  'West Bromwich Albion': 'West Brom',
  'Brighton & Hove Albion': 'Brighton',
  'Leeds United': 'Leeds',
  'Newcastle United': 'Newcastle',
  'Preston North End': 'Preston',
  // Italia
  'AC Milan': 'Milan',
  'AS Roma': 'Roma',
  'Hellas Verona': 'Verona',
  'Inter Milan': 'Inter',
  'FC Sudtirol': 'Sudtirol',
  Entella: 'Virtus Entella',
  // Alemania
  'Bayern München': 'Bayern Munich',
  'Bayern Munchen': 'Bayern Munich',
  'Borussia Dortmund': 'Dortmund',
  'Eintracht Frankfurt': 'Ein Frankfurt',
  '1. FC Köln': 'FC Koln',
  '1.FC Köln': 'FC Koln',
  'Borussia Mönchengladbach': "M'gladbach",
  'Borussia Monchengladbach': "M'gladbach",
  'Bayer Leverkusen': 'Leverkusen',
  'FC St. Pauli': 'St Pauli',
  'VfB Stuttgart': 'Stuttgart',
  'VfL Wolfsburg': 'Wolfsburg',
  'FSV Mainz 05': 'Mainz',
  '1899 Hoffenheim': 'Hoffenheim',
  'SC Freiburg': 'Freiburg',
  'FC Augsburg': 'Augsburg',
  '1. FC Heidenheim': 'Heidenheim',
  'Hamburger SV': 'Hamburg',
  'FC Schalke 04': 'Schalke 04',
  'SC Paderborn 07': 'Paderborn',
  'SV Elversberg': 'Elversberg',
  'VfL Bochum': 'Bochum',
  'Hertha BSC': 'Hertha',
  '1. FC Kaiserslautern': 'Kaiserslautern',
  'Karlsruher SC': 'Karlsruhe',
  '1. FC Magdeburg': 'Magdeburg',
  '1. FC Nürnberg': 'Nurnberg',
  'SpVgg Greuther Fürth': 'Greuther Furth',
  'Fortuna Düsseldorf': 'Fortuna Dusseldorf',
  'Hannover 96': 'Hannover',
  'Eintracht Braunschweig': 'Braunschweig',
  'SV Darmstadt 98': 'Darmstadt',
  'Dynamo Dresden': 'Dresden',
  'Arminia Bielefeld': 'Bielefeld',
  'VfL Osnabruck': 'Osnabruck',
  'Energie Cottbus': 'Cottbus',
  'RB Leipzig': 'RB Leipzig',
  // Francia
  'Paris Saint Germain': 'Paris SG',
  'Stade Brestois 29': 'Brest',
  'Saint Etienne': 'St Etienne',
  'Red Star FC 93': 'Red Star',
  // Países Bajos
  'Fortuna Sittard': 'For Sittard',
  'GO Ahead Eagles': 'Go Ahead Eagles',
  'NEC Nijmegen': 'Nijmegen',
  'PEC Zwolle': 'Zwolle',
  'ADO Den Haag': 'Den Haag',
  'SBV Excelsior': 'Excelsior',
  // Portugal
  'Sporting CP': 'Sp Lisbon',
  'SC Braga': 'Sp Braga',
  'Vitoria Guimaraes': 'Guimaraes',
  'GIL Vicente': 'Gil Vicente',
  // Bélgica
  'Union St. Gilloise': 'St. Gilloise',
  'Union Saint-Gilloise': 'St. Gilloise',
  'Club Brugge KV': 'Club Brugge',
  'Royal Antwerp': 'Antwerp',
  'Sporting Charleroi': 'Charleroi',
  'Standard Liege': 'Standard',
  'Zulte Waregem': 'Waregem',
  'OH Leuven': 'Oud-Heverlee Leuven',
  'Sint-Truiden': 'St Truiden',
  'St. Truiden': 'St Truiden',
  // Escocia
  'Heart Of Midlothian': 'Hearts',
  'Dundee Utd': 'Dundee United',
  // Turquía
  'Istanbul Basaksehir': 'Buyuksehyr',
  'Başakşehir': 'Buyuksehyr',
  'Göztepe': 'Goztep',
  Goztepe: 'Goztep',
  'Fatih Karagümrük': 'Karagumruk',
  'Çaykur Rizespor': 'Rizespor',
  'Gaziantep FK': 'Gaziantep',
  'Amed SK': 'Amedspor',
  'Erzurum BB': 'Erzurumspor',
  // Grecia
  'Olympiakos Piraeus': 'Olympiakos',
  'AEK Athens FC': 'AEK',
  'AEK Athens': 'AEK',
  OFI: 'OFI Crete',
  Volos: 'Volos NFC',
  Levadiakos: 'Levadeiakos',
  Larissa: 'Larisa',
};

/* ---------------- Similitud ---------------- */

const STOP = new Set([
  'fc', 'cf', 'sc', 'ac', 'afc', 'cd', 'ud', 'sd', 'rcd', 'club', 'de', 'calcio', 'sv', 'vfl', 'vfb', 'tsg',
  'fk', 'sk', 'kv', 'krc', 'kaa', 'as', 'ss', 'us', 'cp', 'the', 'football', 'rc',
]);
const EXPAND: Record<string, string> = {
  man: 'manchester', nottm: 'nottingham', weds: 'wednesday', sp: 'sporting', st: 'saint', ein: 'eintracht',
  ath: 'athletic', for: 'fortuna', mgladbach: 'monchengladbach', utd: 'united',
};

export function normTeam(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => EXPAND[t] ?? t)
    .filter((t) => !STOP.has(t));
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const b = s.slice(i, i + 2);
    m.set(b, (m.get(b) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) ?? 0);
  return (2 * inter) / (a.length - 1 + (b.length - 1));
}

export function teamSimilarity(a: string, b: string): number {
  const ta = normTeam(a);
  const tb = normTeam(b);
  const ja = ta.join('');
  const jb = tb.join('');
  if (!ja || !jb) return 0;
  if (ja === jb) return 1;
  let score = dice(ja, jb);
  // contención (p.ej. "osnabruck" ⊂ "vflosnabruck")
  const [short, long] = ja.length <= jb.length ? [ja, jb] : [jb, ja];
  if (short.length >= 4 && long.includes(short)) score = Math.max(score, 0.85);
  // tokens compartidos
  const setB = new Set(tb);
  const shared = ta.filter((t) => setB.has(t) && t.length >= 3).length;
  if (shared) score = Math.max(score, 0.55 + 0.3 * (shared / Math.max(ta.length, tb.length)));
  return score;
}

/**
 * Devuelve el nombre canónico (de `candidates`) para un nombre de la API, o el propio
 * nombre si no se encuentra uno suficientemente parecido.
 */
export function resolveTeamName(apiName: string, candidates: Iterable<string>, threshold = 0.6): string {
  const cands = [...candidates];
  if (!cands.length) return apiName;
  const set = new Set(cands);
  if (set.has(apiName)) return apiName;
  const alias = TEAM_ALIASES[apiName];
  if (alias && set.has(alias)) return alias;
  let best = apiName;
  let bestScore = 0;
  let second = 0;
  for (const c of cands) {
    const s = teamSimilarity(apiName, c);
    if (s > bestScore) {
      second = bestScore;
      bestScore = s;
      best = c;
    } else if (s > second) second = s;
  }
  // exige umbral y que no haya empate ambiguo
  if (bestScore >= threshold && bestScore - second >= 0.05) return best;
  return alias ?? apiName;
}
