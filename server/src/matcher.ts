import path from 'node:path';
import { db } from './db.js';

/** "Super Mario World (USA) (Rev 1)" → "supermarioworld" */
export function normalizeName(name: string): string {
  return name
    .replace(/\.[a-z0-9]{1,4}$/i, '')
    .replace(/[([][^)\]]*[)\]]/g, '')
    .replace(/&/g, 'and')
    .toLowerCase()
    .replace(/\bthe\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** "Game (USA, Europe) (Rev 1)" → usa, europe, rev 1 */
function parenTags(name: string): Set<string> {
  const tags = new Set<string>();
  for (const m of name.matchAll(/\(([^)]+)\)/g)) {
    for (const part of m[1].split(',')) {
      const tag = part.trim().toLowerCase();
      if (tag) tags.add(tag);
    }
  }
  return tags;
}

const PRERELEASE = /^((possible|early|late) )?(beta|proto|prototype|demo|sample|preview|kiosk|debug)\b/;

function isPrerelease(tags: Set<string>): boolean {
  return [...tags].some((t) => PRERELEASE.test(t));
}

interface GameRow {
  id: number;
  name: string;
  crc32: string | null;
}

/**
 * Resolve a normalized-name lookup; when several regional variants share
 * the normalized name, pick a final release over a beta/proto/demo (unless the
 * file says it is one), then the one sharing the most (...) tags with the
 * filename, then the one with the fewest tags the filename doesn't have.
 */
function pickByNorm(
  byNorm: Map<string, GameRow[]>,
  norm: string,
  stem: string,
): GameRow | undefined {
  const candidates = byNorm.get(norm);
  if (!candidates) return undefined;
  if (candidates.length === 1) return candidates[0];
  const fileTags = parenTags(stem);
  let best: GameRow | undefined;
  let bestScore = -Infinity;
  const filePrerelease = isPrerelease(fileTags);
  for (const candidate of candidates) {
    const tags = parenTags(candidate.name);
    let score = isPrerelease(tags) === filePrerelease ? 1_000_000 : 0;
    for (const tag of tags) score += fileTags.has(tag) ? 1000 : -1;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** Link rom_files to canonical games for one system: CRC first, then names. */
export function matchSystem(systemId: string) {
  const games = db
    .prepare('SELECT id, name, crc32 FROM games WHERE system_id = ?')
    .all(systemId) as unknown as GameRow[];
  if (games.length === 0) return;

  const byCrc = new Map<string, GameRow>();
  const byExact = new Map<string, GameRow>();
  const byNorm = new Map<string, GameRow[]>();
  for (const g of games) {
    if (g.crc32) byCrc.set(g.crc32, g);
    byExact.set(g.name.toLowerCase(), g);
    const norm = normalizeName(g.name);
    const list = byNorm.get(norm);
    if (list) list.push(g);
    else byNorm.set(norm, [g]);
  }

  const files = db
    .prepare('SELECT id, filename, crc32 FROM rom_files WHERE system_id = ?')
    .all(systemId) as unknown as { id: number; filename: string; crc32: string | null }[];

  const setGame = db.prepare('UPDATE rom_files SET game_id = ? WHERE id = ?');

  db.exec('BEGIN');
  try {
    for (const file of files) {
      let game: GameRow | undefined;

      if (file.crc32) game = byCrc.get(file.crc32);

      const stem = file.filename.replace(/\.[a-z0-9]{1,4}$/i, '');
      if (!game) game = byExact.get(stem.toLowerCase());

      if (!game) game = pickByNorm(byNorm, normalizeName(file.filename), stem);

      // last resort: drop a " - Subtitle" segment the DAT may not use
      // ("Street Fighter II - The World Warrior" → "Street Fighter II")
      if (!game && stem.includes(' - ')) {
        game = pickByNorm(byNorm, normalizeName(stem.split(' - ')[0]), stem);
      }

      setGame.run(game?.id ?? null, file.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
