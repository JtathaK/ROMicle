import { db } from './db.js';
import { config } from './config.js';
import { parseDat, extractRegion } from './clrmamepro.js';
import { syncFacts } from './gameFacts.js';
import { applyRatings } from './launchbox.js';
import { errorText, log } from './log.js';
import { datPathCandidates, SystemDef } from './systems.js';
import { titleInfo } from './titles.js';

/** raise when more is read from the game lists, so they're downloaded again */
const DAT_FORMAT = 3;
const DAT_REFRESH_MS = 7 * 24 * 60 * 60 * 1000; // weekly

async function fetchDat(def: SystemDef): Promise<string | null> {
  for (const candidate of datPathCandidates(def)) {
    const url = `${config.libretroDbBase}/${candidate.split('/').map(encodeURIComponent).join('/')}`;
    try {
      const res = await fetch(url);
      if (res.ok) {
        const text = await res.text();
        if (text.includes('game (') || text.includes('game(')) return text;
      }
    } catch {
      // network failure — try next candidate
    }
  }
  return null;
}

export async function syncDatIfNeeded(def: SystemDef): Promise<void> {
  const row = db.prepare('SELECT dat_synced_at, dat_format FROM systems WHERE id = ?').get(def.id) as
    | { dat_synced_at: string | null; dat_format: number | null }
    | undefined;
  if (row?.dat_synced_at && row.dat_format === DAT_FORMAT) {
    const age = Date.now() - new Date(row.dat_synced_at).getTime();
    if (age < DAT_REFRESH_MS) return;
  }
  await syncDat(def);
}

/**
 * Removes entries that are no longer in the list, usually because they were
 * renamed there. Whatever pointed at one moves to the entry for the same file.
 */
function removeStale(systemId: string, current: Set<string>): number {
  const rows = db
    .prepare('SELECT id, name, crc32, monitored FROM games WHERE system_id = ?')
    .all(systemId) as { id: number; name: string; crc32: string | null; monitored: number }[];
  const stale = rows.filter((r) => !current.has(r.name));
  // a list that suddenly shrinks this much is more likely a bad download
  if (stale.length > rows.length / 2) return 0;

  const byCrc = new Map(
    rows.filter((r) => r.crc32 && current.has(r.name)).map((r) => [r.crc32, r.id]),
  );
  const inQueue = db.prepare('SELECT 1 FROM queue WHERE game_id = ?');
  let removed = 0;
  for (const game of stale) {
    const now = game.crc32 ? byCrc.get(game.crc32) : undefined;
    if (now !== undefined) {
      if (game.monitored) db.prepare('UPDATE games SET monitored = 1 WHERE id = ?').run(now);
      db.prepare('UPDATE OR IGNORE collection_items SET game_id = ? WHERE game_id = ?').run(now, game.id);
      for (const table of ['rom_files', 'queue', 'history']) {
        db.prepare(`UPDATE ${table} SET game_id = ? WHERE game_id = ?`).run(now, game.id);
      }
    } else if (game.monitored || inQueue.get(game.id)) {
      continue; // still wanted, and nothing takes its place
    }
    db.prepare('DELETE FROM games WHERE id = ?').run(game.id);
    removed++;
  }
  return removed;
}

export async function syncDat(def: SystemDef): Promise<{ games: number } | { error: string }> {
  const text = await fetchDat(def);
  if (!text) {
    log.warn('Game lists', `No game list could be downloaded for ${def.name}`);
    return { error: `No DAT found for ${def.name}` };
  }

  const games = parseDat(text);
  if (games.length === 0) return { error: `DAT for ${def.name} parsed to zero games` };

  const upsert = db.prepare(
    `INSERT INTO games (system_id, name, region, crc32, size, serial, title, extra, english, quality)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(system_id, name) DO UPDATE SET
       region = excluded.region, crc32 = excluded.crc32,
       size = excluded.size, serial = excluded.serial,
       title = excluded.title, extra = excluded.extra,
       english = excluded.english, quality = excluded.quality`,
  );

  // entries kept from an older list still need a title
  const untitled = db.prepare(
    'UPDATE games SET title = ?, extra = ?, english = ?, quality = ? WHERE id = ?',
  );

  let removed = 0;
  db.exec('BEGIN');
  try {
    const names = new Set<string>();
    for (const game of games) {
      if (names.has(game.name)) continue; // dats occasionally repeat entries
      names.add(game.name);
      const rom = game.roms[0];
      const info = titleInfo(game.name, rom?.name);
      upsert.run(
        def.id,
        game.name,
        extractRegion(game.name),
        rom?.crc ?? null,
        rom?.size ?? null,
        game.serial ?? null,
        info.title,
        info.extra,
        info.english,
        info.quality,
      );
    }
    removed = removeStale(def.id, names);
    for (const row of db
      .prepare('SELECT id, name FROM games WHERE system_id = ? AND title IS NULL')
      .all(def.id) as { id: number; name: string }[]) {
      const info = titleInfo(row.name);
      untitled.run(info.title, info.extra, info.english, info.quality, row.id);
    }
    db.prepare('UPDATE systems SET dat_synced_at = ?, dat_format = ? WHERE id = ?').run(
      new Date().toISOString(),
      DAT_FORMAT,
      def.id,
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  // nice to have, so the list itself still counts as synced without it
  await syncFacts(def).catch((err) =>
    log.warn('Game lists', `No game details for ${def.name}: ${errorText(err)}`),
  );
  applyRatings(def.id);
  log.info(
    'Game lists',
    `${def.name}: ${games.length} entries` + (removed ? `, ${removed} outdated ones removed` : ''),
  );
  return { games: games.length };
}
