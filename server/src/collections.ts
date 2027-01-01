import { db } from './db.js';
import { defaultRegion, regionRank } from './gameList.js';
import { systemById } from './systems.js';
import { bareName, plainName, shortName } from './titles.js';

/**
 * Collections: hand-picked sets of games you own, sized to fit a memory card.
 * collectionFiles.ts turns one into a folder, a USB copy or a ZIP.
 */

export interface CollectionRow {
  id: number;
  name: string;
  /** size printed on the card, in bytes; null = no limit */
  card_bytes: number | null;
  /** name of its network folder while it's shared */
  folder: string | null;
  shared_mode: 'link' | 'copy' | null;
  shared_at: string | null;
}

/** formatting takes some of a card, and files fill whole blocks */
const USABLE = 0.98;
export const usableBytes = (card: number | null) => (card === null ? null : Math.floor(card * USABLE));

export const getCollection = (id: number) =>
  db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as unknown as CollectionRow | undefined;

export const allCollections = () =>
  db.prepare('SELECT * FROM collections ORDER BY name COLLATE NOCASE').all() as unknown as CollectionRow[];

export function gameIdsIn(id: number): number[] {
  const rows = db.prepare('SELECT game_id AS id FROM collection_items WHERE collection_id = ?').all(id);
  return (rows as { id: number }[]).map((r) => r.id);
}

export function bytesIn(id: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(rf.size), 0) AS bytes
       FROM collection_items ci JOIN rom_files rf ON rf.game_id = ci.game_id
       WHERE ci.collection_id = ?`,
    )
    .get(id) as { bytes: number };
  return row.bytes;
}

export function systemsIn(id: number) {
  const rows = db
    .prepare(
      `SELECT g.system_id AS id, COUNT(DISTINCT g.id) AS games, COALESCE(SUM(rf.size), 0) AS bytes
       FROM collection_items ci JOIN games g ON g.id = ci.game_id
       LEFT JOIN rom_files rf ON rf.game_id = g.id
       WHERE ci.collection_id = ? GROUP BY g.system_id`,
    )
    .all(id) as { id: string; games: number; bytes: number }[];
  return rows
    .map((r) => ({ ...r, name: systemById(r.id)?.name ?? r.id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The best known games in it, for a picture. */
export function coversOf(id: number): number[] {
  const rows = db
    .prepare(
      `SELECT g.id FROM collection_items ci JOIN games g ON g.id = ci.game_id
       WHERE ci.collection_id = ? ORDER BY g.votes DESC, g.name LIMIT 5`,
    )
    .all(id) as { id: number }[];
  return rows.map((r) => r.id);
}

export function gamesIn(id: number) {
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.system_id AS systemId, g.year, g.rating, g.votes,
         SUM(rf.size) AS size, COUNT(rf.id) AS files
       FROM collection_items ci JOIN games g ON g.id = ci.game_id
       LEFT JOIN rom_files rf ON rf.game_id = g.id
       WHERE ci.collection_id = ? GROUP BY g.id ORDER BY g.name COLLATE NOCASE`,
    )
    .all(id) as { id: number; name: string; systemId: string }[];
  return rows.map((g) => ({
    ...g,
    label: shortName(g.name),
    systemName: systemById(g.systemId)?.name ?? g.systemId,
  }));
}

// ------------------------------------------------------------ choosing games

const DISC = / \((?:dis[ck]|side|tape) [^()]*\)/i;
const discless = (name: string) => name.replace(DISC, '');

interface Owned {
  id: number;
  name: string;
  system_id: string;
  bytes: number;
}

/** The discs that belong with this one (and itself), as one is no use without the others. */
function withOtherDiscs(gameId: number): Owned[] {
  const query = `SELECT g.id, g.name, g.system_id, SUM(rf.size) AS bytes
    FROM games g JOIN rom_files rf ON rf.game_id = g.id`;
  const game = db.prepare(`${query} WHERE g.id = ? GROUP BY g.id`).get(gameId) as unknown as
    | Owned
    | undefined;
  if (!game) return [];
  const at = game.name.search(DISC);
  if (at < 0) return [game];
  const start = game.name.slice(0, at);
  const related = db
    .prepare(`${query} WHERE g.system_id = ? AND substr(g.name, 1, ?) = ? GROUP BY g.id`)
    .all(game.system_id, start.length, start) as unknown as Owned[];
  return related.filter((g) => discless(g.name) === discless(game.name));
}

export interface AddResult {
  added: number;
  /** left out because there's no room */
  tooBig: number;
  /** left out because there's no file for it */
  notOwned: number;
}

/** Adds games in this order, leaving out what doesn't fit on the card. */
export function addGames(collection: CollectionRow, ids: number[]): AddResult {
  const limit = usableBytes(collection.card_bytes) ?? Infinity;
  const present = new Set(gameIdsIn(collection.id));
  let used = bytesIn(collection.id);
  const result: AddResult = { added: 0, tooBig: 0, notOwned: 0 };
  const insert = db.prepare(
    'INSERT OR IGNORE INTO collection_items (collection_id, game_id) VALUES (?, ?)',
  );
  db.exec('BEGIN');
  try {
    for (const id of ids) {
      if (present.has(id)) continue;
      const discs = withOtherDiscs(id).filter((g) => !present.has(g.id));
      const bytes = discs.reduce((sum, g) => sum + g.bytes, 0);
      if (discs.length === 0) {
        result.notOwned++;
      } else if (used + bytes > limit) {
        result.tooBig++;
      } else {
        for (const g of discs) {
          insert.run(collection.id, g.id);
          present.add(g.id);
          result.added++;
        }
        used += bytes;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return result;
}

export function removeGames(collectionId: number, ids: number[]): void {
  const remove = db.prepare('DELETE FROM collection_items WHERE collection_id = ? AND game_id = ?');
  db.exec('BEGIN');
  try {
    for (const id of ids) {
      remove.run(collectionId, id);
      for (const disc of withOtherDiscs(id)) remove.run(collectionId, disc.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// --------------------------------------------------------------- suggestions

export const SUGGESTION_KINDS = ['popular', 'rated', 'mix', 'gems'] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

export interface SuggestOptions {
  kind: SuggestionKind;
  /** only these; empty = all */
  systems: string[];
  /** take turns between systems, rather than letting the best known ones fill it */
  spread: boolean;
  /** also games few people know or like */
  deep: boolean;
  /** space to fill */
  bytes: number;
  /** most games to pick */
  max: number | null;
}

interface Candidate {
  ids: number[];
  label: string;
  title: string;
  systemId: string;
  size: number;
  year: number | null;
  votes: number;
  rating: number | null;
  score: number;
  gem: boolean;
}

/** What's normal for a system: half its games have fewer votes, half score lower. */
interface Typical {
  votes: number;
  score: number;
  /** hidden gems: known to some, but not to many, and liked by nearly all of them */
  gem: { fewest: number; most: number; score: number };
}

/** a game needs this many votes before a good rating means anything */
const ENOUGH_VOTES = 5;
/** a better known game in a new box isn't a hidden gem */
const REPACKAGED = /\b(edition|collection|compilation|trilogy|pack|anthology|hits|competition|classic nes series|\d+[- ]in[- ]1)\b| [+&] /i;
/** of every four games in a mix, how many are well known */
const MIX_POPULAR = 3;
/** one game shouldn't take more than this much of the space, if others can fill it */
const BIG_SHARE = 0.25;

const at = (sorted: number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;

/** What's normal for a system, going by every game on it and not just the ones here. */
function typicalFor(systemId: string): Typical {
  const rows = db
    .prepare(
      `SELECT votes, score, MAX(title) FROM games
       WHERE system_id = ? AND score IS NOT NULL AND votes >= ${ENOUGH_VOTES} GROUP BY lb_id`,
    )
    .all(systemId) as { votes: number; score: number }[];
  const ascending = (numbers: number[]) => numbers.sort((a, b) => a - b);
  const votes = ascending(rows.map((r) => r.votes));
  const fewest = Math.max(15, at(votes, 0.3));
  const most = at(votes, 0.7);
  const lessKnown = rows.filter((r) => r.votes >= fewest && r.votes <= most);
  return {
    votes: at(votes, 0.5),
    score: at(ascending(rows.map((r) => r.score)), 0.5),
    gem: {
      fewest,
      most,
      // with only a handful of rated games, nothing can be said about what's hidden
      score: rows.length < 20 ? Infinity : at(ascending(lessKnown.map((r) => r.score)), 0.75),
    },
  };
}

/** rank of versions from a region where a game is likely to be in English */
const WESTERN_RANK = 3;

/** One entry per owned game: its best version, with all its discs. */
function candidates(systems: string[]): Candidate[] {
  const rank = regionRank(defaultRegion());
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.system_id AS systemId, g.year, g.rating, g.lb_id AS lbId,
         COALESCE(g.english, 1) AS english,
         COALESCE(g.votes, 0) AS votes, COALESCE(g.score, 0) AS score,
         ${rank.sql} AS rank, SUM(rf.size) AS size
       FROM games g JOIN rom_files rf ON rf.game_id = g.id
       WHERE COALESCE(g.extra, 0) = 0 GROUP BY g.id
       ORDER BY rank, g.quality DESC, g.name`,
    )
    .all(...rank.params) as unknown as (Omit<Candidate, 'ids' | 'label' | 'title' | 'gem'> & {
    id: number;
    name: string;
    lbId: number | null;
    english: number;
    rank: number;
  })[];

  const only = new Set(systems);
  const typical = new Map<string, Typical>();
  const games = new Map<string, Candidate & { release: string }>();
  for (const row of rows) {
    if (only.size > 0 && !only.has(row.systemId)) continue;
    const title = plainName(bareName(row.name));
    const key = `${row.systemId}/${title}`;
    const release = discless(row.name);
    // the same game may have another name elsewhere, e.g. Contra and Probotector
    const sameGame = row.lbId === null ? key : `${row.systemId}#${row.lbId}`;
    const known = games.get(key) ?? games.get(sameGame);
    if (known) {
      // another disc of the version already picked; other versions aren't needed
      if (known.release === release) {
        known.ids.push(row.id);
        known.size += row.size;
      }
      continue;
    }
    if (!typical.has(row.systemId)) typical.set(row.systemId, typicalFor(row.systemId));
    const { gem } = typical.get(row.systemId)!;
    const game = {
      ids: [row.id],
      release,
      label: bareName(row.name),
      title,
      systemId: row.systemId,
      size: row.size,
      year: row.year,
      votes: row.votes,
      rating: row.rating,
      score: row.score,
      gem:
        row.votes >= gem.fewest &&
        row.votes <= gem.most &&
        row.score >= gem.score &&
        row.rank <= WESTERN_RANK &&
        row.english === 1 &&
        !REPACKAGED.test(row.name),
    };
    games.set(key, game);
    games.set(sameGame, game);
  }
  return [...new Set(games.values())].map(({ release: _, ...game }) => game);
}

/** One game from each system at a time, keeping each system's own order. */
function inTurns(games: Candidate[]): Candidate[] {
  const bySystem = new Map<string, Candidate[]>();
  for (const game of games) {
    const list = bySystem.get(game.systemId);
    if (list) list.push(game);
    else bySystem.set(game.systemId, [game]);
  }
  const result: Candidate[] = [];
  for (let i = 0; result.length < games.length; i++) {
    for (const list of bySystem.values()) if (i < list.length) result.push(list[i]);
  }
  return result;
}

function inOrder(games: Candidate[], options: SuggestOptions): Candidate[] {
  const usual = new Map(
    [...new Set(games.map((g) => g.systemId))].map((id) => [id, typicalFor(id)]),
  );
  const popular = games
    .filter((g) => options.deep || (g.votes > 0 && g.votes >= usual.get(g.systemId)!.votes))
    .sort((a, b) => b.votes - a.votes || b.score - a.score);
  const byScore = (list: Candidate[]) => [...list].sort((a, b) => b.score - a.score || b.votes - a.votes);
  // ratings of little-known games don't compare well between systems
  const gems = inTurns(byScore(games.filter((g) => g.gem)));

  if (options.kind === 'popular') return popular;
  if (options.kind === 'gems') return gems;
  if (options.kind === 'rated') {
    return byScore(
      games.filter((g) => options.deep || (g.score > 0 && g.score >= usual.get(g.systemId)!.score)),
    );
  }
  const mixed: Candidate[] = [];
  // systems take turns within each kind, so that the mix stays even from the first game on
  const wellKnown = popular.filter((g) => !g.gem);
  const known = options.spread ? inTurns(wellKnown) : wellKnown;
  while (known.length > 0 || gems.length > 0) {
    mixed.push(...known.splice(0, MIX_POPULAR), ...gems.splice(0, 1));
  }
  return mixed;
}

/** Picks games to fill the space with. Nothing is added yet. */
export function suggest(collectionId: number, options: SuggestOptions) {
  const present = new Set(gameIdsIn(collectionId));
  const all = candidates([]);
  // the same name on two systems is usually the same game
  const taken = new Set(all.filter((g) => g.ids.some((id) => present.has(id))).map((g) => g.title));
  const games = candidates(options.systems).filter((g) => !taken.has(g.title));

  const best = inOrder(games, options);
  const order = options.spread && options.kind !== 'mix' ? inTurns(best) : best;

  const picked = new Set<Candidate>();
  let bytes = 0;
  const full = () => options.max !== null && picked.size >= options.max;
  for (const biggest of [options.bytes * BIG_SHARE, Infinity]) {
    for (const game of order) {
      if (full()) break;
      if (taken.has(game.title) || game.size > biggest || bytes + game.size > options.bytes) continue;
      picked.add(game);
      taken.add(game.title);
      bytes += game.size;
    }
  }
  return {
    games: order
      .filter((g) => picked.has(g))
      .map(({ title: _, score: __, ...g }) => ({
        ...g,
        systemName: systemById(g.systemId)?.name ?? g.systemId,
      })),
    bytes,
    /** everything suitable is in, and there's still room */
    ranOut: !full() && order.every((g) => picked.has(g) || taken.has(g.title)),
  };
}
