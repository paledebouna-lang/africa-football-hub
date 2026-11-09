import "dotenv/config";
import { prisma, engageGroup, dropStale } from "./lib/league-import";

/** Afrique du Sud, saison 2026/2027 — Betway Premiership et National First Division, relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";
const COUNTRY_CODE = "ZAF";

const D1: Record<string, string> = {
  "Mamelodi Sundowns": "Mamelodi Sundowns",
  "Orlando Pirates": "Orlando Pirates",
  "AmaZulu FC": "AmaZulu",
  "Milford FC": "Milford FC",
  "Kaizer Chiefs": "Kaizer Chiefs",
  "Sekhukhune United": "Sekhukhune United",
  "Chippa United": "Chippa United",
  Stellenbosch: "Stellenbosch FC",
  "Kruger United": "Kruger United",
  "Lamontville Golden Arrows": "Lamontville Golden Arrows",
  "Polokwane City": "Polokwane City",
  "TS Galaxy": "TS Galaxy",
  "Durban City FC": "Durban City",
  "Siwelele FC": "Siwelele",
  "Marumo Gallants FC": "Marumo Gallants",
  "Richards Bay FC": "Richards Bay",
};

const MATCH_ALIASES: Record<string, string> = {
  Gallants: "Marumo Gallants FC",
  Siwelele: "Siwelele FC",
  Milford: "Milford FC",
  Sekhukhune: "Sekhukhune United",
  "Orlando Pirates": "Orlando Pirates",
  "Kaizer Chiefs": "Kaizer Chiefs",
  AmaZulu: "AmaZulu FC",
  "Golden Arrows": "Lamontville Golden Arrows",
  Polokwane: "Polokwane City",
  "TS Galaxy": "TS Galaxy",
  "Chippa Utd": "Chippa United",
  "Kruger Utd": "Kruger United",
  "Richards Bay FC": "Richards Bay FC",
  Sundowns: "Mamelodi Sundowns",
  "Durban City": "Durban City FC",
};

const D2: Record<string, string> = {
  "Cape Town City FC": "Cape Town City FC",
  "Magesi FC": "Magesi FC",
  "Lerumo Lions": "Lerumo Lions",
  "Real Native FC": "Real Native FC",
  "Hope FC": "Hope FC",
  "Hungry Lions FC": "Hungry Lions FC",
  "Upington City FC": "Upington City FC",
  "Highbury FC": "Highbury FC",
  "North West University": "North West University",
  "Gomora United": "Gomora United",
  Leicesterford: "Leicesterford City",
  "University of Pretoria FC": "University of Pretoria FC",
  "Midlands Wanderers FC": "Midlands Wanderers FC",
  "The Bees FC": "The Bees FC",
  "ORBIT College FC": "Orbit College",
  "Venda FC": "Venda FC",
};

const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-10-30", home: "Gallants", away: "Siwelele", homeScore: 3, awayScore: 2 },
  { kickoff: "2026-10-31", home: "Milford", away: "Sekhukhune", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-10-31", home: "Orlando Pirates", away: "Kaizer Chiefs", homeScore: 2, awayScore: 1 },
  { kickoff: "2026-10-31", home: "AmaZulu", away: "Golden Arrows", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-10-31", home: "Polokwane", away: "TS Galaxy", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-10-31", home: "Stellenbosch", away: "Chippa Utd", homeScore: 0, awayScore: 2 },
  { kickoff: "2026-10-31", home: "Kruger Utd", away: "Richards Bay FC", homeScore: 3, awayScore: 1 },
  { kickoff: "2026-10-31", home: "Sundowns", away: "Durban City", homeScore: 4, awayScore: 1 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "betway-premiership-zaf" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "national-first-division-zaf" } });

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
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 9,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2).length} équipes D2, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
