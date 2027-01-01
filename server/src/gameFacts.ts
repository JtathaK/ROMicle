import { config } from './config.js';
import { db } from './db.js';
import { DatBlock, parseDatBlocks } from './clrmamepro.js';
import { SystemDef } from './systems.js';

/** What libretro-database knows about a game; any of it can be missing. */
export interface GameFacts {
  year?: number;
  month?: number;
  developer?: string;
  publisher?: string;
  genre?: string;
  series?: string;
  players?: number;
  rating?: string;
  description?: string;
}

/** lists holding one fact each, matched to games by checksum */
const LISTS = [
  'releaseyear',
  'releasemonth',
  'developer',
  'publisher',
  'genre',
  'franchise',
  'maxusers',
  'esrb',
  'gametdb',
];

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => {
  const n = Number(str(v));
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

function factsOf(block: DatBlock): GameFacts {
  const year = num(block.releaseyear);
  const month = num(block.releasemonth);
  const facts: GameFacts = {
    year: year && year > 1970 && year < 2100 ? year : undefined,
    month: month && month <= 12 ? month : undefined,
    developer: str(block.developer),
    publisher: str(block.publisher),
    genre: str(block.genre),
    series: str(block.franchise),
    players: num(block.users),
    rating: str(block.esrb_rating),
    description: str(block.description),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined));
}

const serialKey = (serial: string) => serial.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Downloads the facts about a system's games. Keeps the old ones if that fails. */
export async function syncFacts(def: SystemDef): Promise<number> {
  const file = `${def.libretroName}.dat`;
  const texts = await Promise.all(
    // disc systems have one big list directly in metadat instead
    [`metadat/${file}`, ...LISTS.map((list) => `metadat/${list}/${file}`)].map(async (p) => {
      try {
        const url = `${config.libretroDbBase}/${p.split('/').map(encodeURIComponent).join('/')}`;
        const res = await fetch(url);
        return res.ok ? await res.text() : '';
      } catch {
        return '';
      }
    }),
  );
  if (texts.every((t) => !t)) return 0;

  const games = db
    .prepare('SELECT id, name, crc32, serial FROM games WHERE system_id = ?')
    .all(def.id) as { id: number; name: string; crc32: string | null; serial: string | null }[];
  const byCrc = new Map(games.filter((g) => g.crc32).map((g) => [g.crc32!, g.id]));
  const byName = new Map(games.map((g) => [g.name.toLowerCase(), g.id]));
  const bySerial = new Map(
    games.filter((g) => g.serial).map((g) => [serialKey(g.serial!), g.id]),
  );

  const found = new Map<number, GameFacts>();
  for (const text of texts) {
    for (const block of parseDatBlocks(text)) {
      const facts = factsOf(block);
      if (Object.keys(facts).length === 0) continue;
      const roms = (Array.isArray(block.rom) ? block.rom : [block.rom]).filter(
        (r): r is DatBlock => typeof r === 'object' && r !== null,
      );
      const ids = new Set<number | undefined>();
      for (const rom of roms) {
        const crc = str(rom.crc);
        const name = str(rom.name)?.replace(/\.\w{1,4}$/, '');
        if (crc) ids.add(byCrc.get(crc.toLowerCase().padStart(8, '0')));
        if (name) ids.add(byName.get(name.toLowerCase()));
      }
      const name = str(block.comment) ?? str(block.name);
      const serial = str(block.serial);
      if (name) ids.add(byName.get(name.toLowerCase()));
      if (serial) ids.add(bySerial.get(serialKey(serial)));
      for (const id of ids) if (id !== undefined) found.set(id, { ...facts, ...found.get(id) });
    }
  }

  const save = db.prepare(
    `INSERT INTO game_facts (game_id, data) VALUES (?, ?)
     ON CONFLICT(game_id) DO UPDATE SET data = excluded.data`,
  );
  db.exec('BEGIN');
  try {
    for (const [id, facts] of found) save.run(id, JSON.stringify(facts));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return found.size;
}

/** Facts about a game, with gaps filled from its other versions. */
export function getFacts(gameId: number): GameFacts {
  const rows = db
    .prepare(
      `SELECT f.data FROM games g
         JOIN games v ON v.system_id = g.system_id AND (v.id = g.id OR v.title = g.title)
         JOIN game_facts f ON f.game_id = v.id
       WHERE g.id = ? ORDER BY v.id = g.id DESC, v.extra, v.quality DESC, v.name`,
    )
    .all(gameId) as { data: string }[];
  const all = rows.map((r) => JSON.parse(r.data) as GameFacts);
  const listed = db
    .prepare('SELECT l.facts FROM games g JOIN lb_games l ON l.id = g.lb_id WHERE g.id = ?')
    .get(gameId) as { facts: string } | undefined;
  if (listed) all.push(JSON.parse(listed.facts) as GameFacts);
  const facts = Object.assign({}, ...[...all].reverse()) as GameFacts;
  // a month only makes sense with the year it belongs to
  const dated = all.find((f) => f.year);
  facts.month = dated?.month;
  return facts;
}
