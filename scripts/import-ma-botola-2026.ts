import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { slugify } from "../src/lib/slug";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

/** Maroc, saison 2026/2027 — engagés Botola Pro (D1) et Botola Pro 2 (D2), relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";

// Nom Sofascore -> nom du club déjà enregistré sur le site. Absents = créés.
const D1: Record<string, string> = {
  KACM: "KAC Marrakech",
  CODM: "COD Meknès",
  WAC: "Wydad Athletic Club",
  "Raja CA": "Raja Club Athletic",
  "AS FAR": "AS FAR",
  MAS: "Maghreb de Fès",
  "Ittihad Tanger": "IR Tanger",
  HUSA: "Hassania Agadir (HUSA)",
  "Union Touarga": "Union Touarga (UTS Rabat)",
  DHJ: "Difaâ El Jadidi (DHJ)",
  "FUS Rabat": "FUS Rabat",
  "RS Berkane": "RS Berkane",
  USAT: "Amal Tiznit",
  "WS Temara": "Widad Temara",
  "Moghreb Tetouan": "Moghreb Tétouan",
  "Renaissance Zemamra": "RCA Zemamra",
};

const D2: Record<string, string> = {
  "Olympique Dcheira": "Olympique Dcheira",
  "Union Sportive Yacoub El Mansour": "US Yacoub El Mansour",
  "Olympic Safi": "OC Safi",
  "Ittihad Zemmouri Khémisset": "Ittihad Zemmouri Khémisset",
  "Wydad de Fès": "Wydad de Fès",
  "Stade Marocain": "Stade Marocain",
  "USM Oujda": "USM Oujda",
  "Olympique de Khouribga": "Olympique de Khouribga",
  "Kénitra Athlétic Club": "Kénitra Athlétic Club",
  "MC Oujda": "MC Oujda",
  "JS Massira": "JS Massira",
  "Chabab Benguerir": "Chabab Benguerir",
  "Jeunesse Sportive Soualem": "Jeunesse Sportive Soualem",
  "Union Sportive Boujaad": "Union Sportive Boujaad",
  "Chabab Atlas Khénifra": "Chabab Atlas Khénifra",
  "SC Chabab Mohammédia": "SC Chabab Mohammédia",
};

/** Résultats du dernier round complet (Round 7), Botola Pro, pour une photo à jour. */
const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-11-06", home: "HUSA", away: "RS Berkane", homeScore: 2, awayScore: 2 },
  { kickoff: "2026-11-06", home: "Union Touarga", away: "USAT", homeScore: 0, awayScore: 2 },
  { kickoff: "2026-11-07", home: "KACM", away: "WAC", homeScore: 2, awayScore: 1 },
  { kickoff: "2026-11-07", home: "MAS", away: "FUS Rabat", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-07", home: "Moghreb Tetouan", away: "CODM", homeScore: 0, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Renaissance Zemamra", away: "WS Temara", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "AS FAR", away: "DHJ", homeScore: 3, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Raja CA", away: "Ittihad Tanger", homeScore: 2, awayScore: 0 },
];

async function uniqueClubSlug(base: string): Promise<string> {
  let candidate = base;
  for (let n = 2; await prisma.club.findUnique({ where: { slug: candidate } }); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

async function clubFor(siteName: string, competitionId: string) {
  const existing = await prisma.club.findFirst({ where: { nameFr: { equals: siteName, mode: "insensitive" } } });
  if (existing) return existing;

  const slug = await uniqueClubSlug(slugify(`${siteName} MAR`));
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
    // A promoted/relegated club must leave its old division's engagement, or
    // it shows up as "engagé" in both at once.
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
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "botola-pro-mar" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "botola-pro-2-mar" } });

  const d1Clubs = await engageGroup(D1, d1.id, season.id);
  await engageGroup(D2, d2.id, season.id);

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
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 7,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2).length} équipes D2, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
