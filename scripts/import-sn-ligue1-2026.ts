import "dotenv/config";
import { prisma, engageGroup, dropStale } from "./lib/league-import";

/** Sénégal, saison 2026/2027 — Ligue 1 et Ligue 2, relevés sur Sofascore. */
const SEASON_LABEL = "2026/2027";
const COUNTRY_CODE = "SEN";

const D1: Record<string, string> = {
  "US Goree": "US Gorée",
  "ASC HLM": "HLM Dakar",
  "ASC Jaraaf": "ASC Jaraaf",
  "Guediawaye FC": "Guédiawaye FC",
  "AJEL de Rufisque": "AJEL (Rufisque)",
  "Académie Génération Foot": "Génération Foot",
  "ASC Diambars": "Diambars",
  "Teungueth FC": "Teungueth FC",
  "Wally Daan FC": "Wally Daan",
  "AS Dakar Sacré-Cœur": "Dakar Sacré-Coeur",
  "Stade de Mbour": "Stade de Mbour",
  "Casa Sport": "Casa Sports",
  "AS Pikine": "AS Pikine",
  "US Ouakam": "US Ouakam",
  "Essamaye FC": "Essamaye",
  "ASC Linguere": "La Linguère",
};

const MATCH_ALIASES: Record<string, string> = {
  Goree: "US Goree",
  "Dakar Sacré-Cœur": "AS Dakar Sacré-Cœur",
  Pikine: "AS Pikine",
  "Wally Daan": "Wally Daan FC",
  "AJEL de Rufisque": "AJEL de Rufisque",
  Casa: "Casa Sport",
  Diambars: "ASC Diambars",
  Mbour: "Stade de Mbour",
  Jaraaf: "ASC Jaraaf",
  TFC: "Teungueth FC",
  "ASC HLM": "ASC HLM",
  Ouakam: "US Ouakam",
  "Génération Foot": "Académie Génération Foot",
  Guediawaye: "Guediawaye FC",
  Linguere: "ASC Linguere",
};

const D2: Record<string, string> = {
  "AS Douanes": "AS Douanes",
  "Dakar Universite Club": "Dakar Universite Club",
  "Guelwaar FC": "Guelwaar FC",
  "AS Saloum": "AS Saloum",
  "ASC Niarry Tally": "ASC Niarry Tally",
  "AS Bambey": "AS Bambey",
  "Teranga SC": "Teranga SC",
  "Oslo FA": "Oslo FA",
  "Jamono Fatick": "Jamono Fatick",
  "Amitie FC": "Amitie FC",
  Kaffrine: "Kaffrine",
  "UCST Port": "UCST Port",
  "ASAC Ndiambour": "ASAC Ndiambour",
  "Thies FC": "Thies FC",
};

const RESULTS: { kickoff: string; home: string; away: string; homeScore: number; awayScore: number }[] = [
  { kickoff: "2026-11-07", home: "Goree", away: "Essamaye FC", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-07", home: "Dakar Sacré-Cœur", away: "Pikine", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-07", home: "Wally Daan", away: "AJEL de Rufisque", homeScore: 0, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Casa", away: "Diambars", homeScore: 1, awayScore: 1 },
  { kickoff: "2026-11-08", home: "Mbour", away: "Jaraaf", homeScore: 0, awayScore: 0 },
  { kickoff: "2026-11-08", home: "TFC", away: "ASC HLM", homeScore: 1, awayScore: 2 },
  { kickoff: "2026-11-08", home: "Ouakam", away: "Génération Foot", homeScore: 1, awayScore: 0 },
  { kickoff: "2026-11-08", home: "Guediawaye", away: "Linguere", homeScore: 1, awayScore: 0 },
];

function dbNameFor(matchName: string): string {
  const key = MATCH_ALIASES[matchName] ?? matchName;
  return D1[key];
}

async function main() {
  const season = await prisma.season.findUniqueOrThrow({ where: { label: SEASON_LABEL } });
  const d1 = await prisma.competition.findUniqueOrThrow({ where: { slug: "senegal-ligue-1-sen" } });
  const d2 = await prisma.competition.findUniqueOrThrow({ where: { slug: "ligue-2-sen" } });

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
        date: new Date(r.kickoff), status: "PLAYED", homeScore: r.homeScore, awayScore: r.awayScore, matchday: 4,
      },
    });
    created += 1;
  }

  console.log(`--- Terminé : ${Object.keys(D1).length} équipes D1, ${Object.keys(D2).length} équipes D2, ${created} résultats créés ---`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
