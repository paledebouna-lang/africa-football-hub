import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { slugify } from "../src/lib/slug";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

/** Algérie, saison 2026/2027 — engagés Ligue 1 et Ligue 2 Mobilis, relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";

const D1: Record<string, string> = {
  "CR Belouizdad": "CR Belouizdad",
  "JS Kabylie": "JS Kabylie",
  "MC Alger": "MC Alger",
  "MB Rouissat": "MB Rouissat",
  "MC Oran": "MC Oran",
  "USM Alger": "USM Alger",
  "Olympique Akbou": "Olympique Akbou",
  "JS El Biar": "JS El Biar",
  "CR Temouchent": "CR Temouchent",
  "ES Sétif": "ES Sétif",
  "ES Ben Aknoun": "ES Ben Aknoun",
  "CS Constantine": "CS Constantine",
  "USM Khenchela": "USM Khenchela",
  "JS Saoura": "JS Saoura",
  "ASO Chlef": "ASO Chlef",
  "US Biskra": "US Biskra",
};

/** Noms courts utilisés sur la page des matchs -> clé du dictionnaire D1 ci-dessus. */
const MATCH_ALIASES: Record<string, string> = {
  Kabylie: "JS Kabylie",
  Sétif: "ES Sétif",
  Rouissat: "MB Rouissat",
  "El Biar": "JS El Biar",
  Biskra: "US Biskra",
  Chlef: "ASO Chlef",
  Khenchela: "USM Khenchela",
  Temouchent: "CR Temouchent",
  "Ben Aknoun": "ES Ben Aknoun",
  Belouizdad: "CR Belouizdad",
  Saoura: "JS Saoura",
  Constantine: "CS Constantine",
};

const D2: Record<string, string> = {
  "MSP Batna": "MSP Batna",
  "JS Azazga": "JS Azazga",
  "USM Annaba": "USM Annaba",
  "JSM Skikda": "JSM Skikda",
  "MO Béjaïa": "MO Béjaïa",
  "NC Magra": "NC Magra",
  "MO Constantine": "MO Constantine",
  "AS Khroub": "AS Khroub",
  "CA Batna": "CA Batna",
  "NRB Beni Oulbene": "NRB Beni Oulbene",
  "US Chaouia": "US Chaouia",
  "Paradou AC": "Paradou AC",
  "NRBB Teleghma": "NRBB Teleghma",
  "IRB Nezla": "IRB Nezla",
  "JS Djijel": "JS Djijel",
  "CR Beni Thour": "CR Beni Thour",
};

/** Round 9, Ligue 1 — matchs joués (un report exclu). */
const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-11-07", home: "Olympique Akbou", away: "Kabylie", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-07", home: "Sétif", away: "Rouissat", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "El Biar", away: "MC Alger", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Biskra", away: "Chlef", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Khenchela", away: "Temouchent", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Ben Aknoun", away: "Belouizdad", homeScore: 0, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Saoura", away: "Constantine", homeScore: 1, awayScore: 0 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function uniqueClubSlug(base: string): Promise<string> {
  let candidate = base;
  for (let n = 2; await prisma.club.findUnique({ where: { slug: candidate } }); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

async function clubFor(siteName: string, competitionId: string) {
  const existing = await prisma.club.findFirst({ where: { nameFr: { equals: siteName, mode: "insensitive" } } });
  if (existing) return existing;

  const slug = await uniqueClubSlug(slugify(`${siteName} DZA`));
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
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "algerian-ligue-1-dza" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "ligue-2-mobilis-dza" } });

  const d1Clubs = await engageGroup(D1, d1.id, season.id);
  const d2Clubs = await engageGroup(D2, d2.id, season.id);
  const d1Ids = new Set(d1Clubs.map((c) => c.id));
  const d2Ids = new Set(d2Clubs.map((c) => c.id));

  // Clubs still tagged D1 from a previous import but absent from this season's
  // roster (relegated elsewhere, not tracked here): drop their stale D1 entry.
  const stale = await prisma.clubCompetition.findMany({
    where: { competitionId: d1.id, seasonId: season.id, clubId: { notIn: [...d1Ids, ...d2Ids] } },
    include: { club: true },
  });
  for (const entry of stale) {
    await prisma.clubCompetition.delete({ where: { id: entry.id } });
    console.log(`Retiré de la Ligue 1 (hors effectif actuel) : ${entry.club.nameFr}`);
  }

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
