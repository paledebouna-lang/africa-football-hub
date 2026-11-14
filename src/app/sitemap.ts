import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { routing } from "@/i18n/routing";
import { siteUrl } from "@/lib/seo";

const STATIC_PATHS = ["", "/competitions", "/transfers", "/news"];

/** One entry per locale for `path`, each pointing at its siblings via hreflang. */
function entriesFor(path: string, lastModified?: Date): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(
    routing.locales.map((l) => [l, `${siteUrl}/${l}${path}`]),
  );
  return routing.locales.map((locale) => ({
    url: languages[locale],
    lastModified,
    alternates: { languages },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [clubs, players, competitions, coaches, countries] = await Promise.all([
    prisma.club.findMany({ select: { slug: true, updatedAt: true } }),
    prisma.player.findMany({ select: { slug: true, updatedAt: true } }),
    prisma.competition.findMany({ select: { slug: true, updatedAt: true } }),
    prisma.coach.findMany({ select: { slug: true, updatedAt: true } }),
    prisma.country.findMany({ select: { slug: true, updatedAt: true } }),
  ]);

  return [
    ...STATIC_PATHS.flatMap((path) => entriesFor(path)),
    ...competitions.flatMap((c) => entriesFor(`/competitions/${c.slug}`, c.updatedAt)),
    ...clubs.flatMap((c) => entriesFor(`/clubs/${c.slug}`, c.updatedAt)),
    ...players.flatMap((p) => entriesFor(`/players/${p.slug}`, p.updatedAt)),
    ...coaches.flatMap((c) => entriesFor(`/coaches/${c.slug}`, c.updatedAt)),
    ...countries.flatMap((c) => entriesFor(`/national-teams/${c.slug}`, c.updatedAt)),
  ];
}
