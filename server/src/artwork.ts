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

function thumbnailUrls(libretroName: string, gameName: string): string[] {
  const file = `Named_Boxarts/${encodeURIComponent(`${libretroSanitize(gameName)}.png`)}`;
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
const misses = new Map<number, number>();
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000; // when a source was only temporarily unavailable
const inflight = new Map<number, Promise<string | null>>();

function cachedCover(systemId: string, gameId: number): string | null {
  const base = path.join(config.configDir, 'mediacover', systemId, String(gameId));
  if (fs.existsSync(`${base}.png`)) return `${base}.png`;
  if (fs.existsSync(`${base}.jpg`)) return `${base}.jpg`;
  return null;
}

/** Returns a local file path to the box art, downloading + caching it if needed. */
export async function getArtwork(gameId: number): Promise<string | null> {
  const game = db
    .prepare('SELECT id, system_id, name, serial FROM games WHERE id = ?')
    .get(gameId) as
    | { id: number; system_id: string; name: string; serial: string | null }
    | undefined;
  if (!game) return null;

  const local = cachedCover(game.system_id, game.id);
  if (local) return local;

  const missedAt = misses.get(gameId);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return null;

  const existing = inflight.get(gameId);
  if (existing) return existing;

  const promise = downloadArtwork(game).finally(() => inflight.delete(gameId));
  inflight.set(gameId, promise);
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

// ------------------------------------------------- system console icons

const SYSTEM_ART_BASE =
  process.env.SYSTEM_ART_BASE ??
  'https://raw.githubusercontent.com/libretro/retroarch-assets/master/xmb/monochrome/png';

const systemMisses = new Map<string, number>();
const systemInflight = new Map<string, Promise<string | null>>();

/** Console icon for a system (white-on-transparent, from retroarch-assets). */
export async function getSystemArt(systemId: string): Promise<string | null> {
  const def = systemById(systemId);
  if (!def) return null;

  const local = path.join(config.configDir, 'mediacover', '_systems', `${systemId}.png`);
  if (fs.existsSync(local)) return local;

  const missedAt = systemMisses.get(systemId);
  if (missedAt && Date.now() - missedAt < MISS_TTL_MS) return null;

  const existing = systemInflight.get(systemId);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const url = `${SYSTEM_ART_BASE}/${encodeURIComponent(def.libretroName)}.png`;
      const res = await fetch(url);
      if (!res.ok) {
        systemMisses.set(systemId, Date.now());
        return null;
      }
      const data = Buffer.from(await res.arrayBuffer());
      await fsp.mkdir(path.dirname(local), { recursive: true });
      await fsp.writeFile(local, data);
      return local;
    } catch {
      systemMisses.set(systemId, Date.now());
      return null;
    } finally {
      systemInflight.delete(systemId);
    }
  })();
  systemInflight.set(systemId, promise);
  return promise;
}

async function downloadArtwork(game: {
  id: number;
  system_id: string;
  name: string;
  serial: string | null;
}): Promise<string | null> {
  const def = systemById(game.system_id);
  if (!def) return null;

  const candidates = [
    ...thumbnailUrls(def.libretroName, game.name),
    ...gametdbUrls(game.system_id, game.serial),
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
        `${game.id}.${ext}`,
      );
      await fsp.mkdir(path.dirname(local), { recursive: true });
      await fsp.writeFile(local, data);
      return local;
    } catch {
      temporaryFailure = true; // try next source
    }
  }
  misses.set(game.id, temporaryFailure ? Date.now() - MISS_TTL_MS + RETRY_AFTER_MS : Date.now());
  return null;
}
