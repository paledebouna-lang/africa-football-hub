import "dotenv/config";
import { prisma, engageGroup, dropStale } from "./lib/league-import";

/** Nigeria, saison 2026/2027 — Premier Football League et National League, relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";
const COUNTRY_CODE = "NGA";

const D1: Record<string, string> = {
  "Ikorodu City": "Ikorodu City",
  "Inter Lagos FC": "Inter Lagos",
  "Kun Khalifat FC": "Kun Khalifat FC",
  "Kano Pillars": "Kano Pillars",
  "Sporting Lagos FC": "Sporting Lagos",
  "Rivers United": "Rivers United",
  "Abia Warriors": "Abia Warriors",
  "Doma United FC": "Doma United",
  "Barau FC": "Barau FC",
  "Shooting Stars": "Shooting Stars",
  "Bendel Insurance FC": "Bendel Insurance",
  "Niger Tornadoes": "Niger Tornadoes",
  "Enugu Rangers International": "Rangers International",
  "Kwara United": "Kwara United",
  "Nasarawa United": "Nasarawa United",
  "Plateau United": "Plateau United",
  "Ranchers Bees": "Ranchers Bees",
  Enyimba: "Enyimba FC",
  "Warri Wolves FC": "Warri Wolves",
  "Katsina United": "Katsina United",
};

const MATCH_ALIASES: Record<string, string> = {
  "Kun Khalifat": "Kun Khalifat FC",
  "Kano Pillars": "Kano Pillars",
  "Abia Warriors": "Abia Warriors",
  "Doma United FC": "Doma United",
  Barau: "Barau FC",
  "Shooting Stars": "Shooting Stars",
  "Bendel Insurance": "Bendel Insurance FC",
  "Niger Tornadoes": "Niger Tornadoes",
  "Enugu Rangers": "Enugu Rangers International",
  "Kwara Utd": "Kwara United",
  "Nasarawa Utd": "Nasarawa United",
  "Plateau Utd": "Plateau United",
  "Ranchers Bees": "Ranchers Bees",
  Enyimba: "Enyimba",
  "Warri Wolves": "Warri Wolves FC",
  "Katsina Utd": "Katsina United",
  "Ikorodu City": "Ikorodu City",
  "Inter Lagos FC": "Inter Lagos",
};

const D2: Record<string, string> = Object.fromEntries(
  [
    "Daurama FC", "Heartland Owerri FC", "Crown FC", "Akubudike FC", "AbakalIki FC",
    "Edel FC", "Sunshine Stars", "Stormers SC", "Godswill Akpabio FC", "Smart City FC", "Dokkal Khairu",
    "ABS FC", "FC Sokoto United", "Yobe Desert Stars", "Mighty Jets Feeders Fc", "FC Basira",
    "Adamawa United FC", "Gombe United FC", "Jigawa Golden Stars", "Wikki Tourists FC", "Kada Warriors FC",
    "Remo Stars", "Calabar Rovers", "Akwa United", "Ekiti United FC", "Bayelsa United FC", "Abia Comets",
    "Lobi Stars", "Bichi First FC", "FC Kebbi United", "Eko United FC",
  ].map((n) => [n, n]),
);
D2["Wikki Tourists FC"] = "Wikki Tourists";
D2["Bayelsa United FC"] = "Bayelsa United";
D2["El Kanemi Warriors"] = "El-Kanemi Warriors";

const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-11-06", home: "Kun Khalifat", away: "Kano Pillars", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Abia Warriors", away: "Doma United FC", homeScore: 2, awayScore: 2 },
  { kickoff: "2026-11-08", home: "Barau", away: "Shooting Stars", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Bendel Insurance", away: "Niger Tornadoes", homeScore: 2, awayScore: 2 },
  { kickoff: "2026-11-08", home: "Enugu Rangers", away: "Kwara Utd", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Nasarawa Utd", away: "Plateau Utd", homeScore: 3, awayScore: 3 },
  { kickoff: "2026-11-08", home: "Ranchers Bees", away: "Enyimba", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Warri Wolves", away: "Katsina Utd", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-09", home: "Ikorodu City", away: "Inter Lagos FC", homeScore: 2, awayScore: 2 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "nigeria-premier-football-league-nga" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "nigeria-national-league-nnl-nga" } });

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
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 12,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2).length} équipes D2, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
