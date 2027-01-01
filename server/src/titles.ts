/**
 * Works out what a database entry is from its No-Intro / Redump name:
 * which game it's a version of, and how good a pick that version would be.
 */

export interface TitleInfo {
  /** same for every version of one game, on one system */
  title: string;
  /** 1 = not an original retail release: demo, prototype, pirate, homebrew, modern re-release */
  extra: number;
  /** 1 = playable in English, as far as the name says */
  english: number;
  /** higher = better pick among versions for the same region */
  quality: number;
}

const LANGUAGES = /^[A-Z][a-z](-[A-Z][a-z]+)?([,+] ?[A-Z][a-z](-[A-Z][a-z]+)?)*$/;
const REGIONS =
  /^(USA|Europe|Japan|World|Australia|New Zealand|Canada|France|Germany|Italy|Spain|Portugal|Greece|Korea|China|Taiwan|Hong Kong|Brazil|Latin America|Argentina|Mexico|Netherlands|Belgium|Austria|Switzerland|Sweden|Norway|Denmark|Finland|Scandinavia|Poland|Russia|Turkey|India|South Africa|UK|United Kingdom|Ireland|Asia|Unknown)(, |$)/;
const NOT_RELEASED =
  /^((possible|early|late|auto|tech|playable) )?(beta|proto|prototype|demo|sample|preview|kiosk|debug|pirate|aftermarket|test program|program|promo|trial|alpha|build)\b/i;
// sold years later for a modern machine or mini console, often in regions that never got the original
const REISSUE =
  /virtual console|switch|evercade|steam|\bgog\b|collection|museum|classic mini|(genesis|mega drive) mini|retro-bit|limited run|strictly limited|qubyte|disney classic games|collector's series|adventure anthology|animal crossing|sega channel|sega ages|sega reactor|piko interactive|incube8|modretro|ratalaika|red art games|super fighter team/i;
const DEMO_DISC = /\bdemos?\b|\bplaystation( \d)? magazine\b|\bmagazine issue\b/i;
/** discs of one game stay separate, as they're separate files */
const PART = /\b(dis[ck]|side|tape)\b/i;
const EXPECTED = /^(unl|pal|rerelease|[A-Z]{4}-\d+.*)$/i;

function tagsOf(name: string): string[] {
  return [...name.matchAll(/\(([^()]*)\)/g)].map((m) => m[1].trim());
}

export const bareName = (name: string) => name.replace(/\s*\([^()]*\)/g, '').trim();

/** "Rev 2" / "v02.01" / "Rev A" as a number that sorts */
function versionOf(tag: string): number | null {
  const rev = tag.match(/^rev (\d+|[a-z])$/i);
  if (rev) return /\d/.test(rev[1]) ? Number(rev[1]) * 10_000 : (rev[1].toUpperCase().charCodeAt(0) - 64) * 10_000;
  const v = tag.match(/^v(\d+)(?:\.(\d+))?/i);
  return v && Math.min(Number(v[1]), 99) * 10_000 + Math.min(Number(v[2] ?? 0), 9999);
}

/** The game's name without region, language and version, e.g. for display. */
export function shortName(name: string): string {
  const parts = tagsOf(name).filter((t) => PART.test(t));
  return [bareName(name), ...parts.map((p) => `(${p})`)].join(' ');
}

/** romName is the file name in the database, which sometimes says more than the entry's name. */
export function titleInfo(name: string, romName = ''): TitleInfo {
  const tags = tagsOf(name);
  const bare = bareName(name);
  const key = shortName(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]/gu, '');

  const extra =
    /^\[BIOS\]/i.test(name) ||
    DEMO_DISC.test(bare) ||
    [...tags, ...tagsOf(romName)].some((t) => NOT_RELEASED.test(t)) ||
    tags.some((t) => !REGIONS.test(t) && REISSUE.test(t));

  const languages = tags.find((t) => LANGUAGES.test(t));
  const english = !languages || /\bEn\b/.test(languages);

  let version = 0;
  let unusual = 0; // e.g. "Alt", "Limited Edition"
  for (const tag of tags) {
    const v = versionOf(tag);
    if (v !== null) version = Math.max(version, v);
    else if (!REGIONS.test(tag) && !LANGUAGES.test(tag) && !PART.test(tag) && !EXPECTED.test(tag)) unusual++;
  }

  return {
    title: key || bare.toLowerCase(),
    extra: extra ? 1 : 0,
    english: english ? 1 : 0,
    quality: (english ? 1e8 : 0) - Math.min(unusual, 9) * 1e7 + Math.min(version, 9_999_999),
  };
}

/** "Legend of Zelda, The - A Link to the Past" → "The Legend of Zelda: A Link to the Past" */
export function naturalName(name: string): string {
  return bareName(name)
    .split(' - ')
    .map((part) => part.replace(/^(.+), (The|An?|Les?|La|Der|Die|Das|El|Los|Las|Il)$/, '$2 $1'))
    .join(': ');
}

/** for comparing names: no punctuation, accents, leading "the" or "Disney's", or "(1994 video game)" */
export const plainName = (name: string) =>
  name
    .replace(/\s*\([^()]*\)$/, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/^((walt )?disney('s|[/-]pixar('s)?| interactive's)|tom clancy's|sid meier's|the) /, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** The same for one game in any database, whatever its punctuation and word order. */
export const matchKey = (name: string) => plainName(naturalName(name));
