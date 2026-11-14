import { routing, type Locale } from "@/i18n/routing";

export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.africafoot.org").replace(/\/$/, "");

/** Absolute URL of `path` (e.g. "/clubs/asec-mimosas") in every locale, keyed by locale. */
function localizedUrls(path: string): Record<Locale, string> {
  return Object.fromEntries(routing.locales.map((l) => [l, `${siteUrl}/${l}${path}`])) as Record<Locale, string>;
}

/**
 * Canonical + hreflang alternates for a locale-agnostic path (slugs are shared
 * across locales, only the `/fr|en|ar` segment changes).
 */
export function alternatesFor(locale: Locale, path: string) {
  const languages = localizedUrls(path);
  return {
    canonical: languages[locale],
    languages: { ...languages, "x-default": languages[routing.defaultLocale] },
  };
}

/** Serializes structured data for a <script type="application/ld+json">, escaping "<" so no tag can break out. */
export function jsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
