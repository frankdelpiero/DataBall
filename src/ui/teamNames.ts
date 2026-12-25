/**
 * Nombre de la fuente (football-data, sin tildes y abreviado) → nombre visible.
 * Se aplica al cargar los datos (data.ts, kits.ts): el resto de la web solo conoce el nombre visible.
 * Los ficheros de public/data conservan el nombre de la fuente.
 */
const NAMES: Record<string, string> = {
  // España
  Alaves: 'Alavés', 'Ath Bilbao': 'Athletic Club', 'Ath Madrid': 'Atlético de Madrid', Espanol: 'Espanyol',
  'La Coruna': 'Deportivo', Malaga: 'Málaga', Santander: 'Racing de Santander', Sociedad: 'Real Sociedad',
  Vallecano: 'Rayo Vallecano', Almeria: 'Almería', Cadiz: 'Cádiz', Castellon: 'Castellón', 'Celta B': 'Celta Fortuna',
  Cordoba: 'Córdoba', Leganes: 'Leganés', Mirandes: 'Mirandés', 'Sociedad B': 'Real Sociedad B', 'Sp Gijon': 'Sporting de Gijón',
  // Inglaterra
  'Man City': 'Manchester City', 'Man United': 'Manchester United', "Nott'm Forest": 'Nottingham Forest',
  'Sheffield Weds': 'Sheffield Wednesday', Peterboro: 'Peterborough', 'Bristol Rvs': 'Bristol Rovers', Wolves: 'Wolverhampton',
  'Milton Keynes Dons': 'MK Dons', 'Boston Utd': 'Boston United',
  // Italia
  Sudtirol: 'Südtirol', Verona: 'Hellas Verona',
  // Alemania
  'Bayern Munich': 'Bayern de Múnich', Dortmund: 'Borussia Dortmund', 'Ein Frankfurt': 'Eintracht Fráncfort', 'FC Koln': 'Colonia',
  Hamburg: 'Hamburgo', "M'gladbach": 'Mönchengladbach', Mainz: 'Mainz 05', Wolfsburg: 'Wolfsburgo', Freiburg: 'Friburgo',
  Augsburg: 'Augsburgo', Leverkusen: 'Bayer Leverkusen', 'St Pauli': 'St. Pauli', 'Union Berlin': 'Union Berlín',
  Nurnberg: 'Núremberg', 'Greuther Furth': 'Greuther Fürth', 'Fortuna Dusseldorf': 'Fortuna Düsseldorf', Osnabruck: 'Osnabrück',
  Hertha: 'Hertha Berlín', Hannover: 'Hannover 96', Cottbus: 'Energie Cottbus', Dresden: 'Dinamo Dresde',
  Bielefeld: 'Arminia Bielefeld', Braunschweig: 'Eintracht Braunschweig',
  // Francia
  'Paris SG': 'PSG', Marseille: 'Marsella', Nice: 'Niza', Monaco: 'Mónaco', Strasbourg: 'Estrasburgo',
  'St Etienne': 'Saint-Étienne', 'Pau FC': 'Pau',
  // Países Bajos y Bélgica
  'For Sittard': 'Fortuna Sittard', Nijmegen: 'NEC Nijmegen', 'Den Haag': 'ADO Den Haag', Zwolle: 'PEC Zwolle', 'PSV Eindhoven': 'PSV',
  'St Truiden': 'Sint-Truiden', 'St. Gilloise': 'Union Saint-Gilloise', Waregem: 'Zulte Waregem', Antwerp: 'Amberes',
  Standard: 'Standard de Lieja', 'Club Brugge': 'Club Brujas', 'Cercle Brugge': 'Cercle Brujas', Gent: 'Gante', Mechelen: 'KV Mechelen',
  'Oud-Heverlee Leuven': 'OH Leuven', 'RAAL La Louviere': 'RAAL La Louvière', 'Lommel SK': 'Lommel',
  // Portugal
  Guimaraes: 'Vitória Guimarães', 'Sp Braga': 'Braga', 'Sp Lisbon': 'Sporting de Portugal', Famalicao: 'Famalicão',
  Maritimo: 'Marítimo', 'Academico Viseu': 'Académico de Viseu', Porto: 'Oporto',
  // Turquía y Grecia
  Besiktas: 'Beşiktaş', Buyuksehyr: 'Başakşehir', Fenerbahce: 'Fenerbahçe', Genclerbirligi: 'Gençlerbirliği', Goztep: 'Göztepe',
  Karagumruk: 'Karagümrük', Kasimpasa: 'Kasımpaşa', Eyupspor: 'Eyüpspor', Corum: 'Çorum', 'OFI Crete': 'OFI Creta',
  Olympiakos: 'Olympiacos', 'Volos NFC': 'Volos',
  // Escocia e Irlanda
  'St Johnstone': 'St. Johnstone', 'St Mirren': 'St. Mirren', 'Airdrie Utd': 'Airdrieonians', 'Inverness C': 'Inverness CT',
  'Raith Rvs': 'Raith Rovers', 'Queen of Sth': 'Queen of the South', 'Queens Park': "Queen's Park", Ayr: 'Ayr United',
  Partick: 'Partick Thistle', Hamilton: 'Hamilton Academical', Stirling: 'Stirling Albion', Morton: 'Greenock Morton',
  'St. Patricks': "St. Patrick's", 'UC Dublin': 'UCD', Galway: 'Galway United', Drogheda: 'Drogheda United',
  // Austria y Suiza
  'A. Lustenau': 'Austria Lustenau', 'Austria Vienna': 'Austria Viena', 'BW Linz': 'Blau-Weiß Linz', 'SK Rapid': 'Rapid Viena',
  Salzburg: 'Salzburgo', Tirol: 'WSG Tirol', Basel: 'Basilea', Luzern: 'Lucerna', Zurich: 'Zúrich', Lausanne: 'Lausana',
  // Países nórdicos
  Aarhus: 'AGF Aarhus', Brondby: 'Brøndby', 'FC Copenhagen': 'Copenhague', Nordsjaelland: 'Nordsjælland', 'Randers FC': 'Randers',
  Sonderjyske: 'Sønderjyske', 'Bodo/Glimt': 'Bodø/Glimt', Lillestrom: 'Lillestrøm', Stromsgodset: 'Strømsgodset', Tromso: 'Tromsø',
  Valerenga: 'Vålerenga', Djurgarden: 'Djurgården', Goteborg: 'IFK Göteborg', Hacken: 'Häcken', 'Malmo FF': 'Malmö',
  Mjallby: 'Mjällby', Norrkoping: 'Norrköping', Orgryte: 'Örgryte', Oster: 'Öster', Varnamo: 'Värnamo', 'Vasteras SK': 'Västerås',
  HJK: 'HJK Helsinki',
  // Polonia y Rumanía
  'Gornik Zabrze': 'Górnik Zabrze', 'Lech Poznan': 'Lech Poznań', 'Lechia Gdansk': 'Lechia Gdańsk', Legia: 'Legia Varsovia',
  'Pogon Szczecin': 'Pogoń Szczecin', Rakow: 'Raków', 'Slask Wroclaw': 'Śląsk Wrocław', 'Termalica B-B.': 'Termalica',
  'Widzew Lodz': 'Widzew Łódź', 'Wieczysta Krakow': 'Wieczysta Kraków', Wisla: 'Wisła Kraków', 'Wisla Plock': 'Wisła Płock',
  Zaglebie: 'Zagłębie Lubin',
  // La fuente escribe el Dinamo de dos formas en la misma temporada: aquí se unen
  'Din. Bucuresti': 'Dinamo București', 'Dinamo Bucuresti': 'Dinamo București',
  'FC Arges': 'Argeș', 'FC Botosani': 'Botoșani', 'FC Hermannstadt': 'Hermannstadt', 'FC Rapid Bucuresti': 'Rapid București',
  'Farul Constanta': 'Farul Constanța', 'FC Voluntari': 'Voluntari', Otelul: 'Oțelul', 'U. Cluj': 'Universitatea Cluj',
  'Univ. Craiova': 'Universitatea Craiova', 'Chindia Targoviste': 'Chindia Târgoviște', 'Csikszereda M. Ciuc': 'Csíkszereda',
  'Metaloglobus Bucharest': 'Metaloglobus', 'Sepsi Sf. Gheorghe': 'Sepsi',
  // Rusia
  'CSKA Moscow': 'CSKA Moscú', 'Dynamo Moscow': 'Dinamo Moscú', 'Lokomotiv Moscow': 'Lokomotiv Moscú', 'Spartak Moscow': 'Spartak Moscú',
  'Rodina Moscow': 'Rodina Moscú', 'Akhmat Grozny': 'Ajmat Grozni', 'Dynamo Makhachkala': 'Dinamo Majachkalá', 'FK Rostov': 'Rostov',
  'Pari NN': 'Pari Nizhni Nóvgorod', 'Rubin Kazan': 'Rubin Kazán',
  // América
  'Atlanta Utd': 'Atlanta United', 'CF Montreal': 'CF Montréal', 'Los Angeles FC': 'Los Ángeles FC', 'Los Angeles Galaxy': 'LA Galaxy',
  'New York City': 'New York City FC', Charlotte: 'Charlotte FC', 'Atl. San Luis': 'Atlético San Luis', 'Club America': 'América',
  'Club Leon': 'León', 'Club Tijuana': 'Tijuana', 'Guadalajara Chivas': 'Chivas', Juarez: 'Juárez', 'Mazatlan FC': 'Mazatlán',
  Queretaro: 'Querétaro', 'UNAM Pumas': 'Pumas', 'Tigres UANL': 'Tigres', 'Athletico-PR': 'Athletico Paranaense',
  'Atletico-MG': 'Atlético Mineiro', 'Botafogo RJ': 'Botafogo', Ceara: 'Ceará', 'Chapecoense-SC': 'Chapecoense',
  'Flamengo RJ': 'Flamengo', Gremio: 'Grêmio', 'Sao Paulo': 'São Paulo', Vitoria: 'Vitória', Vasco: 'Vasco da Gama',
  Bragantino: 'Red Bull Bragantino', 'Argentinos Jrs': 'Argentinos Juniors', 'Atl. Tucuman': 'Atlético Tucumán',
  'Central Cordoba': 'Central Córdoba', 'Dep. Riestra': 'Deportivo Riestra', 'Estudiantes L.P.': 'Estudiantes',
  'Estudiantes Rio Cuarto': 'Estudiantes de Río Cuarto', 'Gimnasia L.P.': 'Gimnasia La Plata', Huracan: 'Huracán',
  'Ind. Rivadavia': 'Independiente Rivadavia', Lanus: 'Lanús', 'Newells Old Boys': "Newell's Old Boys",
  'San Martin S.J.': 'San Martín de San Juan', 'Sarmiento Junin': 'Sarmiento', 'Talleres Cordoba': 'Talleres',
  'Union de Santa Fe': 'Unión de Santa Fe', 'Velez Sarsfield': 'Vélez Sarsfield',
  // Japón
  Chiba: 'JEF United Chiba', Kyoto: 'Kyoto Sanga', Machida: 'Machida Zelvia', Mito: 'Mito HollyHock', Okayama: 'Fagiano Okayama',
  Verdy: 'Tokyo Verdy',
};

export function teamLabel(source: string): string {
  return NAMES[source] ?? source;
}
