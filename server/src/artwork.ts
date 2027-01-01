import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';
import { systemById } from './systems.js';

/** libretro thumbnail filenames replace these characters with underscores */
export function libretroSanitize(name: string): string {
  return name.replace(/[&*/:`<>?\\|"]/g, '_');
}

/** boxart: the cover; snap: a moment in the game; title: its title screen */
export type ArtworkKind = 'boxart' | 'snap' | 'title';

const THUMBNAIL_FOLDERS: Record<ArtworkKind, string> = {
  boxart: 'Named_Boxarts',
  snap: 'Named_Snaps',
  title: 'Named_Titles',
};

export const isArtworkKind = (kind: string): kind is ArtworkKind =>
  Object.hasOwn(THUMBNAIL_FOLDERS, kind);

function thumbnailUrls(libretroName: string, gameName: string, kind: ArtworkKind): string[] {
  const file = `${THUMBNAIL_FOLDERS[kind]}/${encodeURIComponent(`${libretroSanitize(gameName)}.png`)}`;
  // GitHub repo names use underscores for spaces; HEAD because not every repo is on "master"
  const repo = encodeURIComponent(libretroName.replace(/ /g, '_'));
  return [
    `${config.thumbnailsGithubBase}/${repo}/HEAD/${file}`,
    `${config.thumbnailsBase}/${encodeURIComponent(libretroName)}/${file}`,
  ];
}

function imageExt(data: Buffer): 'png' | 'jpg' | null {
  if (data.length < 100) return null;
  if (data.readUInt32BE(0) === 0x89504e47) return 'png';
  if (data[0] === 0xff && data[1] === 0xd8) return 'jpg';
  return null;
}

/**
 * Download an image. Many covers in the GitHub repos are git symlinks, which
 * raw.githubusercontent.com serves as a text body holding the target's relative
 * path — follow those. Returns null if the image doesn't exist; throws on
 * temporary failures (network, rate limit, server error).
 */
async function fetchImage(
  url: string,
): Promise<{ data: Buffer; ext: 'png' | 'jpg' } | null> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(current);
    if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
    if (!res.ok) return null;
    const data = Buffer.from(await res.arrayBuffer());
    const ext = imageExt(data);
    if (ext) return { data, ext };

    const target = data.length < 1024 ? data.toString('utf8').trim() : '';
    if (!/^[^\r\n<>]+\.(png|jpe?g)$/i.test(target)) return null;
    const next = new URL(target.split('/').map(encodeURIComponent).join('/'), current);
    if (next.origin !== new URL(url).origin) return null;
    current = next.href;
  }
  return null;
}

// negative cache so we don't hammer the CDN for art that doesn't exist
const misses = new Map<string, number>();
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000; // when a source was only temporarily unavailable
const inflight = new Map<string, Promise<string | null>>();

/** file name without extension: "123" for a cover, "123-snap" for a screenshot */
const artworkFile = (gameId: number, kind: ArtworkKind) =>
  kind === 'boxart' ? String(gameId) : `${gameId}-${kind}`;

function cachedArtwork(systemId: string, file: string): string | null {
  const base = path.join(config.configDir, 'mediacover', systemId, file);
  if (fs.existsSync(`${base}.png`)) return `${base}.png`;
  if (fs.existsSync(`${base}.jpg`)) return `${base}.jpg`;
  return null;
}

/** Returns a local file path to a picture of a game, downloading + caching it if needed. */
export async function getArtwork(
  gameId: number,
  kind: ArtworkKind = 'boxart',
): Promise<string | null> {
  const game = db
    .prepare('SELECT id, system_id, name, serial FROM games WHERE id = ?')
    .get(gameId) as
    | { id: number; system_id: string; name: string; serial: string | null }
    | undefined;
  if (!game) return null;

  const key = artworkFile(gameId, kind);
  const local = cachedArtwork(game.system_id, key);
  if (local) return local;

  const missedAt = misses.get(key);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return null;

  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = downloadArtwork(game, kind).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

// GameTDB fills the gaps for modern systems libretro-thumbnails barely covers.
// Its PS3 covers are keyed by disc serial (e.g. BCUS-98103 → BCUS98103).
const GAMETDB_PLATFORMS: Record<string, string> = { ps3: 'ps3' };

function gametdbUrls(systemId: string, serial: string | null): string[] {
  const platform = GAMETDB_PLATFORMS[systemId];
  if (!platform || !serial) return [];
  const id = serial.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (id.length < 8) return [];
  // region dir guess from the serial's 3rd letter, with fallbacks
  const regionChar = id[2];
  const first = regionChar === 'U' ? 'US' : regionChar === 'J' ? 'JA' : regionChar === 'K' ? 'KO' : 'EN';
  const regions = [first, ...['US', 'EN', 'JA'].filter((r) => r !== first)];
  return regions.map((r) => `https://art.gametdb.com/${platform}/cover/${r}/${id}.jpg`);
}

// ------------------------------------------------------- system pictures

const SYSTEM_ART_BASE =
  process.env.SYSTEM_ART_BASE ??
  'https://raw.githubusercontent.com/libretro/retroarch-assets/master/xmb/monochrome/png';

// fanart and logos come from two EmulationStation themes (CC BY-NC-SA, credited in
// the README), each at a fixed version so an update there can't break ROMicle
const SYSTEM_FANART_BASE =
  process.env.SYSTEM_FANART_BASE ??
  'https://raw.githubusercontent.com/fabricecaruso/es-theme-carbon/619342cb5992754c3a76a4baa0ffc434c7411013/art/background';
const SYSTEM_LOGO_BASE =
  process.env.SYSTEM_LOGO_BASE ??
  'https://raw.githubusercontent.com/anthonycaccese/art-book-next-es-de/d772d07109701d9bd7c9fda305bfef6601105ab8/_inc/systems/logos';

/** systems the themes know by another name */
const THEME_NAMES: Record<string, string> = {
  gamecube: 'gc',
  genesis: 'megadrive',
  segacd: 'megacd',
  lynx: 'atarilynx',
  jaguar: 'atarijaguar',
  sg1000: 'sg-1000',
};
const LOGO_NAMES: Record<string, string> = { ...THEME_NAMES, '3ds': 'n3ds', cdi: 'cdimono1' };

/** icon: small white symbol; fanart: photo of the console; logo: its name in white */
export type SystemArtKind = 'icon' | 'fanart' | 'logo';

const isSvg = (data: Buffer) => /<svg[\s>]/i.test(data.subarray(0, 4096).toString('utf8'));

const systemMisses = new Map<string, number>();
const systemInflight = new Map<string, Promise<string | null>>();

/** A picture of a system: returns a local file path, downloading it the first time. */
export async function getSystemArt(
  systemId: string,
  kind: SystemArtKind = 'icon',
): Promise<string | null> {
  const def = systemById(systemId);
  if (!def) return null;

  const { url, file, valid } = {
    icon: {
      url: `${SYSTEM_ART_BASE}/${encodeURIComponent(def.libretroName)}.png`,
      file: `${systemId}.png`,
      valid: (data: Buffer) => imageExt(data) === 'png',
    },
    fanart: {
      url: `${SYSTEM_FANART_BASE}/${THEME_NAMES[systemId] ?? systemId}.jpg`,
      file: `${systemId}-fanart.jpg`,
      valid: (data: Buffer) => imageExt(data) === 'jpg',
    },
    logo: {
      url: `${SYSTEM_LOGO_BASE}/${LOGO_NAMES[systemId] ?? systemId}.svg`,
      file: `${systemId}-logo.svg`,
      valid: isSvg,
    },
  }[kind];
  const local = path.join(config.configDir, 'mediacover', '_systems', file);
  if (fs.existsSync(local)) return local;

  const missedAt = systemMisses.get(file);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return null;

  const existing = systemInflight.get(file);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await fetch(url);
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      const data = Buffer.from(await res.arrayBuffer());
      if (!res.ok || !valid(data)) {
        systemMisses.set(file, Date.now());
        return null;
      }
      await fsp.mkdir(path.dirname(local), { recursive: true });
      await fsp.writeFile(local, data);
      return local;
    } catch {
      // only temporarily unavailable
      systemMisses.set(file, Date.now() - MISS_TTL_MS + RETRY_AFTER_MS);
      return null;
    } finally {
      systemInflight.delete(file);
    }
  })();
  systemInflight.set(file, promise);
  return promise;
}

async function downloadArtwork(
  game: { id: number; system_id: string; name: string; serial: string | null },
  kind: ArtworkKind,
): Promise<string | null> {
  const def = systemById(game.system_id);
  if (!def) return null;

  // covers differ by region, but a screenshot of another version is as good
  const others =
    kind === 'boxart'
      ? []
      : (db
          .prepare(
            `SELECT v.name FROM games g JOIN games v
               ON v.system_id = g.system_id AND v.title = g.title AND v.id <> g.id
             WHERE g.id = ? AND COALESCE(v.extra, 0) = 0 ORDER BY v.quality DESC, v.name LIMIT 3`,
          )
          .all(game.id) as { name: string }[]);
  const candidates = [
    ...[game, ...others].flatMap((v) => thumbnailUrls(def.libretroName, v.name, kind)),
    ...(kind === 'boxart' ? gametdbUrls(game.system_id, game.serial) : []),
  ];

  let temporaryFailure = false;
  for (const url of candidates) {
    try {
      const image = await fetchImage(url);
      if (!image) continue;
      const { data, ext } = image;
      const local = path.join(
        config.configDir,
        'mediacover',
        game.system_id,
        `${artworkFile(game.id, kind)}.${ext}`,
      );
      await fsp.mkdir(path.dirname(local), { recursive: true });
      await fsp.writeFile(local, data);
      return local;
    } catch {
      temporaryFailure = true; // try next source
    }
  }
  misses.set(artworkFile(game.id, kind), temporaryFailure ? Date.now() - MISS_TTL_MS + RETRY_AFTER_MS : Date.now());
  return null;
}
