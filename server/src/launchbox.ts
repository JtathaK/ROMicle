import { once } from 'node:events';
import zlib from 'node:zlib';
import { config } from './config.js';
import { db, getSetting, setSetting } from './db.js';
import { GameFacts } from './gameFacts.js';
import { log } from './log.js';
import { matchKey } from './titles.js';

/**
 * Player ratings (and facts other lists lack) from the LaunchBox Games Database,
 * which publishes everything it has as one file each day. All supported systems
 * are kept, so a system added later has its ratings straight away.
 */

const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** LaunchBox's names for our systems; when two are listed, they share a library */
const PLATFORMS: Record<string, string[]> = {
  nes: ['Nintendo Entertainment System', 'Nintendo Famicom Disk System'],
  snes: ['Super Nintendo Entertainment System'],
  n64: ['Nintendo 64', 'Nintendo 64DD'],
  gb: ['Nintendo Game Boy'],
  gbc: ['Nintendo Game Boy Color'],
  gba: ['Nintendo Game Boy Advance'],
  nds: ['Nintendo DS'],
  '3ds': ['Nintendo 3DS'],
  gamecube: ['Nintendo GameCube'],
  wii: ['Nintendo Wii'],
  virtualboy: ['Nintendo Virtual Boy'],
  pokemini: ['Nintendo Pokemon Mini'],
  genesis: ['Sega Genesis'],
  mastersystem: ['Sega Master System'],
  gamegear: ['Sega Game Gear'],
  sega32x: ['Sega 32X'],
  segacd: ['Sega CD'],
  saturn: ['Sega Saturn'],
  dreamcast: ['Sega Dreamcast'],
  sg1000: ['Sega SG-1000'],
  psx: ['Sony Playstation'],
  ps2: ['Sony Playstation 2'],
  ps3: ['Sony Playstation 3'],
  psp: ['Sony PSP', 'Sony PSP Minis'],
  xbox: ['Microsoft Xbox'],
  xbox360: ['Microsoft Xbox 360'],
  pcengine: ['NEC TurboGrafx-16', 'PC Engine SuperGrafx'],
  pcenginecd: ['NEC TurboGrafx-CD'],
  pcfx: ['NEC PC-FX'],
  atari2600: ['Atari 2600'],
  atari5200: ['Atari 5200'],
  atari7800: ['Atari 7800'],
  lynx: ['Atari Lynx'],
  jaguar: ['Atari Jaguar'],
  ngp: ['SNK Neo Geo Pocket', 'SNK Neo Geo Pocket Color'],
  ngpc: ['SNK Neo Geo Pocket Color', 'SNK Neo Geo Pocket'],
  neogeo: ['SNK Neo Geo AES'],
  neogeocd: ['SNK Neo Geo CD'],
  wonderswan: ['WonderSwan'],
  wonderswancolor: ['WonderSwan Color'],
  colecovision: ['ColecoVision'],
  intellivision: ['Mattel Intellivision'],
  vectrex: ['GCE Vectrex'],
  odyssey2: ['Magnavox Odyssey 2', 'Philips Videopac+'],
  '3do': ['3DO Interactive Multiplayer'],
  cdi: ['Philips CD-i'],
};

interface Entry {
  id: number;
  platform: string;
  name: string;
  rating: number | null;
  votes: number;
  wiki: string | null;
  facts: GameFacts;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    name ? ENTITIES[name] ?? all : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)),
  );

function field(xml: string, name: string): string | undefined {
  const start = xml.indexOf(`<${name}>`);
  if (start < 0) return undefined;
  const from = start + name.length + 2;
  return decode(xml.slice(from, xml.indexOf('<', from))).trim() || undefined;
}

function parseEntry(xml: string): Entry | null {
  const id = Number(field(xml, 'DatabaseID'));
  const name = field(xml, 'Name');
  if (!id || !name) return null;
  const votes = Number(field(xml, 'CommunityRatingCount')) || 0;
  const rating = Number(field(xml, 'CommunityRating')) || 0;
  const [, year, month] = field(xml, 'ReleaseDate')?.match(/^(\d{4})-(\d\d)-/) ?? [];
  const players = Number(field(xml, 'MaxPlayers')) || undefined;
  const facts: GameFacts = {
    year: Number(year ?? field(xml, 'ReleaseYear')) || undefined,
    // 1 January usually means that only the year is known
    month: year && !/-01-01/.test(field(xml, 'ReleaseDate')!) ? Number(month) : undefined,
    developer: field(xml, 'Developer'),
    publisher: field(xml, 'Publisher'),
    genre: field(xml, 'Genres')?.split(/;\s*/).slice(0, 3).join(', '),
    players,
  };
  return {
    id,
    platform: field(xml, 'Platform') ?? '',
    name,
    rating: votes > 0 && rating > 0 ? rating : null,
    votes,
    wiki: field(xml, 'WikipediaURL') ?? null,
    facts,
  };
}

/** Streams Metadata.xml out of the zip: it's over 500 MB, so it never fully exists here. */
async function readMetadata(onRecord: (tag: string, xml: string) => void): Promise<void> {
  const abort = new AbortController();
  const res = await fetch(config.launchboxUrl, {
    headers: { 'User-Agent': 'rom-library-manager/1.0' },
    signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15 * 60_000)]),
  });
  if (!res.ok || !res.body) throw new Error(`LaunchBox answered HTTP ${res.status}`);

  const inflate = zlib.createInflateRaw();
  const decoder = new TextDecoder();
  let text = '';
  inflate.on('data', (chunk: Buffer) => {
    text += decoder.decode(chunk, { stream: true });
    let end = 0;
    for (const m of text.matchAll(/<(Game|GameAlternateName)>([\s\S]*?)<\/\1>/g)) {
      onRecord(m[1], m[2]);
      end = m.index + m[0].length;
    }
    // what's left is the start of a record, or sections of no interest
    text = text.slice(Math.max(end, text.length - 500_000));
  });
  const finished = once(inflate, 'end'); // rejects on a decompression error
  finished.catch(() => {});

  let pending = Buffer.alloc(0);
  let skip = 0;
  let left = -1; // compressed bytes still to come; -1 = not at Metadata.xml yet
  for await (const part of res.body) {
    pending = pending.length > 0 ? Buffer.concat([pending, part]) : Buffer.from(part);
    while (left < 0) {
      const skipped = Math.min(skip, pending.length);
      pending = pending.subarray(skipped);
      skip -= skipped;
      if (skip > 0 || pending.length < 30) break;
      if (pending.readUInt32LE(0) !== 0x04034b50) throw new Error('Unexpected file from LaunchBox');
      const nameLength = pending.readUInt16LE(26);
      const header = 30 + nameLength + pending.readUInt16LE(28);
      if (pending.length < header) break;
      const size = pending.readUInt32LE(18);
      if (pending.toString('utf8', 30, 30 + nameLength) === 'Metadata.xml') left = size;
      else skip = size;
      pending = pending.subarray(header);
    }
    if (left < 0 || pending.length === 0) continue;
    const data = pending.subarray(0, left);
    left -= data.length;
    pending = Buffer.alloc(0);
    if (!inflate.write(data)) await Promise.race([once(inflate, 'drain'), finished]);
    if (left === 0) break;
  }
  abort.abort();
  if (left !== 0) throw new Error('The download from LaunchBox was incomplete');
  inflate.end();
  await finished;
}

export function ratingsAreOld(): boolean {
  const synced = Date.parse(getSetting('launchboxSyncedAt') ?? '');
  return !(Date.now() - synced < REFRESH_MS);
}

/** Downloads the latest ratings for every supported system. */
export async function syncRatings(): Promise<void> {
  const wanted = new Set(Object.values(PLATFORMS).flat());
  const byPlatform = new Map<string, Entry[]>();
  const kept = new Set<number>();
  const otherNames = new Map<number, string[]>();
  await readMetadata((tag, xml) => {
    if (tag === 'Game') {
      const entry = parseEntry(xml);
      if (!entry || !wanted.has(entry.platform)) return;
      kept.add(entry.id);
      const list = byPlatform.get(entry.platform);
      if (list) list.push(entry);
      else byPlatform.set(entry.platform, [entry]);
    } else {
      const id = Number(field(xml, 'DatabaseID'));
      const name = field(xml, 'AlternateName');
      if (name) otherNames.set(id, [...(otherNames.get(id) ?? []), name]);
    }
  });
  if (kept.size === 0) throw new Error('No games in the LaunchBox list');

  const addGame = db.prepare(
    'INSERT OR REPLACE INTO lb_games (id, name, rating, votes, wiki, facts) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const addName = db.prepare('INSERT OR IGNORE INTO lb_names (system_id, key, lb_id) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM lb_names; DELETE FROM lb_games;');
    for (const entry of [...byPlatform.values()].flat()) {
      addGame.run(entry.id, entry.name, entry.rating, entry.votes, entry.wiki, JSON.stringify(entry.facts));
    }
    for (const [systemId, platforms] of Object.entries(PLATFORMS)) {
      const entries = platforms.flatMap((p) => byPlatform.get(p) ?? []);
      // the first to claim a name keeps it: real names before other names, then the better known game
      entries.sort((a, b) => b.votes - a.votes);
      const claim = (name: string, id: number) => {
        const key = matchKey(name);
        if (key) addName.run(systemId, key, id);
      };
      for (const entry of entries) claim(entry.name, entry.id);
      for (const entry of entries) for (const n of otherNames.get(entry.id) ?? []) claim(n, entry.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  setSetting('launchboxSyncedAt', new Date().toISOString());
  for (const { id } of db.prepare('SELECT id FROM systems WHERE folder IS NOT NULL').all() as {
    id: string;
  }[]) {
    applyRatings(id);
  }
  log.info('Ratings', `Ratings updated: ${kept.size} games known`);
}

/** votes a game needs before its own rating counts for more than the average */
const TRUST = 10;

/** Fills in the rating and year that game lists are sorted by. */
export function applyRatings(systemId: string): void {
  const games = db
    .prepare(
      `SELECT g.id, g.name, COALESCE(g.title, g.name) AS title,
         json_extract(f.data, '$.year') AS year
       FROM games g LEFT JOIN game_facts f ON f.game_id = g.id
       WHERE g.system_id = ? ORDER BY g.extra, g.quality DESC, g.name`,
    )
    .all(systemId) as { id: number; name: string; title: string; year: number | null }[];
  const names = new Map(
    (
      db
        .prepare(
          `SELECT n.key, l.id, l.rating, l.votes, json_extract(l.facts, '$.year') AS year
           FROM lb_names n JOIN lb_games l ON l.id = n.lb_id WHERE n.system_id = ?`,
        )
        .all(systemId) as { key: string; id: number; rating: number | null; votes: number; year: number | null }[]
    ).map((row) => [row.key, row]),
  );
  const rated = [...names.values()].filter((r) => r.rating !== null);
  const average = rated.reduce((sum, r) => sum + r.rating!, 0) / (rated.length || 1);

  const yearOfTitle = new Map<string, number>();
  for (const g of games) if (g.year && !yearOfTitle.has(g.title)) yearOfTitle.set(g.title, g.year);

  const save = db.prepare(
    'UPDATE games SET lb_id = ?, rating = ?, votes = ?, score = ?, year = ? WHERE id = ?',
  );
  db.exec('BEGIN');
  try {
    for (const g of games) {
      const lb = names.get(matchKey(g.name));
      // one perfect vote shouldn't beat hundreds of very good ones
      const score =
        lb?.rating != null ? (lb.rating * lb.votes + average * TRUST) / (lb.votes + TRUST) : null;
      save.run(
        lb?.id ?? null,
        lb?.rating ?? null,
        lb?.votes ?? null,
        score,
        g.year ?? yearOfTitle.get(g.title) ?? lb?.year ?? null,
        g.id,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export interface LaunchBoxGame {
  id: number;
  name: string;
  rating: number | null;
  votes: number;
  wiki: string | null;
  facts: GameFacts;
}

export function launchBoxGame(gameId: number): LaunchBoxGame | null {
  const row = db
    .prepare('SELECT l.* FROM games g JOIN lb_games l ON l.id = g.lb_id WHERE g.id = ?')
    .get(gameId) as (Omit<LaunchBoxGame, 'facts'> & { facts: string }) | undefined;
  return row ? { ...row, facts: JSON.parse(row.facts) } : null;
}
