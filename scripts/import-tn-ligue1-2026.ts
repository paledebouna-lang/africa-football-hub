import "dotenv/config";
import { prisma, engageGroup, dropStale } from "./lib/league-import";

/** Tunisie, saison 2026/2027 — engagés Ligue Professionnelle 1 et 2, relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";
const COUNTRY_CODE = "TUN";

const D1: Record<string, string> = {
  "US Ben Guerdane": "US Ben Guerdane",
  "Espérance Sportive De Tunis": "Espérance de Tunis",
  "Stade Tunisien": "Stade Tunisien",
  "Club Africain": "Club Africain",
  "PS Sakiet Eddaïer": "PS Sakiet Eddaïer",
  "US Monastir": "US Monastir",
  "CA Bizertin": "CA Bizertin",
  "CS Sfaxien": "CS Sfaxien",
  "JS Omrane": "JS Omrane",
  "Etoile Sportive Du Sahel": "Étoile du Sahel",
  "Avenir Sportif De La Marsa": "AS Marsa",
  "ES Métlaoui": "ES Métlaoui",
  "ES Zarzis": "ES Zarzis",
  "CS Hammam-Lif": "CS Hammam-Lif",
  "Olympique Béja": "Olympique Béja",
  "ES Hammam-Sousse": "ES Hammam-Sousse",
};

const MATCH_ALIASES: Record<string, string> = {
  Marsa: "Avenir Sportif De La Marsa",
  "Hammam-Lif": "CS Hammam-Lif",
  Bizertin: "CA Bizertin",
  ESHS: "ES Hammam-Sousse",
  Béja: "Olympique Béja",
  "Ben Guerdane": "US Ben Guerdane",
  "S. Tunisien": "Stade Tunisien",
  EST: "Espérance Sportive De Tunis",
  Monastir: "US Monastir",
  Étoile: "Etoile Sportive Du Sahel",
  "PS Sakiet Eddaïer": "PS Sakiet Eddaïer",
  Métlaoui: "ES Métlaoui",
  Zarzis: "ES Zarzis",
};

// Les deux groupes de Ligue 2 sont relevés ensemble, sans poule détaillée.
const D2: Record<string, string> = Object.fromEntries(
  [
    "El Makarem de Mahdia", "CS de Msaken", "CS Chebba", "AS Soliman", "AS Mégrine", "US Tataouine",
    "Stade Soussien", "SC Ben Arous", "Sfax Railways", "AS Agareb", "Oceano Club De Kerkennah",
    "ES Beni Khalled", "BS Bouhajla", "Avenir Sportif De Gabes", "AS Kasserine", "Union Ksour Essef",
    "ES Bouchamma", "CS Korba", "Jendouba Sport", "JS Kairouanaise", "EGS Gafsa", "Kalaa Sport",
    "AS Ariana", "Stade Gabèsien", "CS Redeyef", "CO Médenine", "Olympique De Kef", "SC Moknine",
  ].map((n) => [n, n]),
);
D2["Avenir Sportif De Gabes"] = "AS Gabès";

const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-10-23", home: "Marsa", away: "Hammam-Lif", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-10-23", home: "Bizertin", away: "ESHS", homeScore: 3, awayScore: 1 },
  { kickoff: "2026-10-23", home: "JS Omrane", away: "Béja", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-10-23", home: "Ben Guerdane", away: "S. Tunisien", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-07", home: "EST", away: "Monastir", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-07", home: "Étoile", away: "CS Sfaxien", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-07", home: "PS Sakiet Eddaïer", away: "Club Africain", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Métlaoui", away: "Zarzis", homeScore: 2, awayScore: 1 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "tunisian-ligue-professionnelle-1-tun" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "ligue-professionnelle-2-tun" } });

  const d1Clubs = await engageGroup(D1, d1.id, season.id, COUNTRY_CODE);
  const d2Clubs = await engageGroup(D2, d2.id, season.id, COUNTRY_CODE);
  await dropStale(d1.id, season.id, [...d1Clubs, ...d2Clubs].map((c) => c.id));

  let created = 0;
  for (const r of RESULTS) {
    const home = d1Clubs.find((c) => c.nameFr === dbNameFor(r.home))!;
    const away = d1Clubs.find((c) => c.nameFr === dbNameFor(r.away))!;
    const exists = await prisma.match.findFirst({
      where: { competitionId: d1.id, seasonId: season.id, homeClubId: home.id, awayClubId: away.id, date: new Date(r.kickoff) },
    });
    if (exists) continue;
    await prisma.match.create({
      data: {
        competitionId: d1.id, seasonId: season.id, homeClubId: home.id, awayClubId: away.id,
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 7,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2).length} équipes D2, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
