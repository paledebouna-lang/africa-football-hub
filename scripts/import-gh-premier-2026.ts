import "dotenv/config";
import { prisma, engageGroup, dropStale } from "./lib/league-import";

/**
 * Ghana, saison 2026/2027 — Premier League, relevée sur Sofascore. La
 * Division One ghanéenne est éclatée en zones régionales sur Sofascore
 * (pas de liste unique) : non reprise ici, compétition déjà existante
 * conservée telle quelle en attendant une source plus exploitable.
 */
const SEASON_LABEL = "2026/2027";
const COUNTRY_CODE = "GHA";

const D1: Record<string, string> = {
  "Asante Kotoko SC": "Asante Kotoko",
  "Bibiani Gold Stars FC": "Bibiani Gold Stars",
  "Karela United": "Karela United",
  "Vision FC": "Vision FC",
  "Accra Hearts of Oak": "Hearts of Oak",
  "Heart of Lions": "Heart of Lions",
  "Ashanti Gold": "Ashanti Gold",
  "Young Apostles FC": "Young Apostles",
  "Bechem United": "Bechem United",
  Samartex: "FC Samartex",
  "Berekum Chelsea": "Berekum Chelsea",
  "Aduana Stars FC": "Aduana Stars",
  Dreams: "Dreams FC",
  "Debibi United FC": "Debibi United FC",
  "Medeama SC": "Medeama SC",
  "Swedru All Blacks United FC": "Swedru All Blacks",
  "Port City FC": "Port City FC",
  "Basake Holy Stars FC": "Basake Holy Stars",
};

const MATCH_ALIASES: Record<string, string> = {
  "Karela Utd": "Karela United",
  Vision: "Vision FC",
  "Hearts of Oak": "Accra Hearts of Oak",
  "Heart of Lions": "Heart of Lions",
  Ashgold: "Ashanti Gold",
  "Young Apostles": "Young Apostles FC",
  "Bechem Utd": "Bechem United",
  Samartex: "Samartex",
  "Berekum Chelsea": "Berekum Chelsea",
  Kotoko: "Asante Kotoko SC",
  "Gold Stars": "Bibiani Gold Stars FC",
  "Aduana Stars": "Aduana Stars FC",
  Dreams: "Dreams",
  "Debibi United": "Debibi United FC",
  Medeama: "Medeama SC",
  "Swedru All Blacks": "Swedru All Blacks United FC",
  "Port City": "Port City FC",
  "Basake Holy Stars": "Basake Holy Stars FC",
};

const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-11-06", home: "Karela Utd", away: "Vision", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Hearts of Oak", away: "Heart of Lions", homeScore: 3, awayScore: 3 },
  { kickoff: "2026-11-08", home: "Ashgold", away: "Young Apostles", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Bechem Utd", away: "Samartex", homeScore: 2, awayScore: 2 },
  { kickoff: "2026-11-08", home: "Berekum Chelsea", away: "Kotoko", homeScore: 2, awayScore: 2 },
  { kickoff: "2026-11-08", home: "Gold Stars", away: "Aduana Stars", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Dreams", away: "Debibi United", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Medeama", away: "Swedru All Blacks", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Port City", away: "Basake Holy Stars", homeScore: 1, awayScore: 1 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "ghana-premier-league-gha" } });

  const d1Clubs = await engageGroup(D1, d1.id, season.id, COUNTRY_CODE);
  await dropStale(d1.id, season.id, d1Clubs.map((c) => c.id));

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
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 10,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
