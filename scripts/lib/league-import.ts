import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { slugify } from "../../src/lib/slug";

export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

/** Strips accents/case so "CR Temouchent" matches the existing "CR Témouchent". */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

async function uniqueClubSlug(base: string): Promise<string> {
  let candidate = base;
  for (let n = 2; await prisma.club.findUnique({ where: { slug: candidate } }); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

/** Finds a club by name (accent/case-insensitive) or creates it under `countryCode`. */
export async function clubFor(siteName: string, competitionId: string, countryCode: string) {
  const target = normalize(siteName);
  const candidates = await prisma.club.findMany({ select: { id: true, nameFr: true } });
  const existing = candidates.find((c) => normalize(c.nameFr) === target);
  if (existing) return prisma.club.findUniqueOrThrow({ where: { id: existing.id } });

  const slug = await uniqueClubSlug(slugify(`${siteName} ${countryCode}`));
  console.log(`Club créé : ${siteName}`);
  return prisma.club.create({
    data: { slug, nameFr: siteName, nameEn: siteName, nameAr: siteName, primaryCompetitionId: competitionId },
  });
}

/** Engages every club in `sourceMap` into `competitionId` for the season, moving it out of any other domestic league it was in. */
export async function engageGroup(
  sourceMap: Record<string, string>,
  competitionId: string,
  seasonId: string,
  countryCode: string,
) {
  const clubs = [];
  for (const siteName of Object.values(sourceMap)) clubs.push(await clubFor(siteName, competitionId, countryCode));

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

/** Drops a club's engagement in `competitionId` when it's no longer in this season's roster. */
export async function dropStale(competitionId: string, seasonId: string, keepClubIds: string[]) {
  const stale = await prisma.clubCompetition.findMany({
    where: { competitionId, seasonId, clubId: { notIn: keepClubIds } },
    include: { club: true },
  });
  for (const entry of stale) {
    await prisma.clubCompetition.delete({ where: { id: entry.id } });
    console.log(`Retiré (hors effectif actuel) : ${entry.club.nameFr}`);
  }
}
