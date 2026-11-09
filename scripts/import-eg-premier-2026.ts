import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { slugify } from "../src/lib/slug";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

/** Égypte, saison 2026/2027 — engagés Premier League (D1) et Second Division A (D2), relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";

const D1: Record<string, string> = {
  Pyramids: "Pyramids FC",
  "Al Ahly": "Al Ahly",
  Zamalek: "Zamalek",
  "Cleopatra FC": "Ceramica Cleopatra",
  "Al-Ittihad": "Al Ittihad Alexandrie",
  "Modern Sport": "Modern Sport",
  "Arab Contractors": "Al Mokawloon Al Arab",
  "National Bank": "National Bank of Egypt (Bank El Ahly)",
  Smouha: "Smouha",
  "ZED FC": "ZED FC",
  "Suez Petrojet": "Petrojet",
  "Al-Masry": "Al Masry",
  Canal: "El Qanah",
  "El-Gaish": "Tala'ea El Gaish",
  "Wadi Degla": "Wadi Degla",
  "El-Sharkia Enppi": "ENPPI",
  "Ghazl El Mahalla": "Ghazl El Mahalla",
  Asyut: "Asyut Petroleum",
  "Abu Qir Fertilizers": "Abou Qir Fertilizers",
  "El Gouna": "El Gouna",
};

const D2A: Record<string, string> = {
  "Pharco FC": "Pharco",
  "Ismailia Electricity Club": "Kahraba Ismailia",
  "Haras El Hodoud": "Haras El Hodoud",
  Ismaily: "Ismaily SC",
  "FC Masar": "FC Masar",
  "Malyet Kafr El Zayat": "Malyet Kafr El Zayat",
  "WE SC": "WE SC",
  "El Sekka Al Hadid SC": "El Sekka Al Hadid SC",
  "Al Nasr Cairo": "Al Nasr Cairo",
  "Tersana SC": "Tersana SC",
  "El Mansoura": "El Mansoura",
  "Baladiyet El Mahallah": "Baladiyet El Mahallah",
  "Team FC Cairo": "Team FC Cairo",
  "El-Entag El-Harby": "El-Entag El-Harby",
  "El Dakhlya": "El Dakhlya",
  Tanta: "Tanta",
  "La Viena FC": "La Viena FC",
  "Proxy SC": "Proxy SC",
  "Dayrout SC": "Dayrout SC",
  "Delta United Club": "Delta United Club",
};

/** Round 8, Egyptian Premier League — dernière journée complète au moment de l'import. */
const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-10-28", home: "National Bank", away: "Al-Masry", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-10-28", home: "Zamalek", away: "Arab Contractors", homeScore: 2, awayScore: 1 },
  { kickoff: "2026-10-29", home: "Modern Sport", away: "Al Ahly", homeScore: 0, awayScore: 1 },
  { kickoff: "2026-10-29", home: "Pyramids", away: "Wadi Degla", homeScore: 2, awayScore: 1 },
  { kickoff: "2026-10-30", home: "Asyut", away: "El Gouna", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-10-30", home: "Al-Ittihad", away: "El-Gaish", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-10-30", home: "Canal", away: "El-Sharkia Enppi", homeScore: 1, awayScore: 3 },
  { kickoff: "2026-10-31", home: "Abu Qir Fertilizers", away: "Ghazl El Mahalla", homeScore: 0, awayScore: 1 },
  { kickoff: "2026-10-31", home: "Cleopatra FC", away: "ZED FC", homeScore: 2, awayScore: 1 },
  { kickoff: "2026-10-31", home: "Suez Petrojet", away: "Smouha", homeScore: 1, awayScore: 1 },
];

async function uniqueClubSlug(base: string): Promise<string> {
  let candidate = base;
  for (let n = 2; await prisma.club.findUnique({ where: { slug: candidate } }); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

async function clubFor(siteName: string, competitionId: string) {
  const existing = await prisma.club.findFirst({ where: { nameFr: { equals: siteName, mode: "insensitive" } } });
  if (existing) return existing;

  const slug = await uniqueClubSlug(slugify(`${siteName} EGY`));
  console.log(`Club créé : ${siteName}`);
  return prisma.club.create({
    data: { slug, nameFr: siteName, nameEn: siteName, nameAr: siteName, primaryCompetitionId: competitionId },
  });
}

async function engageGroup(sourceMap: Record<string, string>, competitionId: string, seasonId: string) {
  const clubs = [];
  for (const siteName of Object.values(sourceMap)) clubs.push(await clubFor(siteName, competitionId));

  for (const club of clubs) {
    await prisma.club.update({ where: { id: club.id }, data: { primaryCompetitionId: competitionId } });
    await prisma.clubCompetition.deleteMany({
      where: { clubId: club.id, seasonId, competition: { type: "LEAGUE" }, NOT: { competitionId } },
    });
    await prisma.clubCompetition.upsert({
      where: { clubId_competitionId_seasonId: { clubId: club.id, competitionId, seasonId } },
      update: {},
      create: { clubId: club.id, competitionId, seasonId },
    });
  }
  return clubs;
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "egyptian-premier-league-egy" } });
  const d2a = await prisma.competition.findUniqueOrThrow({ where: { slug: "egyptian-second-division-a-egy" } });

  const d1Clubs = await engageGroup(D1, d1.id, season.id);
  await engageGroup(D2A, d2a.id, season.id);

  let created = 0;
  for (const r of RESULTS) {
    const home = d1Clubs.find((c) => c.nameFr === D1[r.home])!;
    const away = d1Clubs.find((c) => c.nameFr === D1[r.away])!;
    const exists = await prisma.match.findFirst({
      where: { competitionId: d1.id, seasonId: season.id, homeClubId: home.id, awayClubId: away.id, date: new Date(r.kickoff) },
    });
    if (exists) continue;
    await prisma.match.create({
      data: {
        competitionId: d1.id, seasonId: season.id, homeClubId: home.id, awayClubId: away.id,
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 8,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2A).length} équipes D2-A, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
