import { db, getSetting, setSetting } from './db.js';

/** regions whose releases were also the ones sold in the key region */
const REGION_INCLUDES: Record<string, string[]> = { Australia: ['Europe'] };

export const OWNED = 'EXISTS(SELECT 1 FROM rom_files rf WHERE rf.game_id = g.id)';

/** Show one entry per game, or every version in the database? */
export const oneEntryPerGame = () => getSetting('oneEntryPerGame') !== 'false';

/**
 * The region lists open on ('' = all). Until one is chosen that's Australia,
 * which includes Europe. "All" is stored as a word because older versions saved
 * an empty value whenever the settings page was saved, chosen or not.
 */
export function defaultRegion(): string {
  const stored = getSetting('defaultRegion') || 'Australia';
  return stored === 'all' ? '' : stored;
}

export const setDefaultRegion = (region: string) => setSetting('defaultRegion', region || 'all');

interface Sql {
  sql: string;
  params: string[];
}

/** SQL for "released in this region" — "World" releases count for every region */
function regionClause(region: string): Sql {
  if (!region) return { sql: '1', params: [] };
  const included = REGION_INCLUDES[region] ?? [];
  const any = [...included.map(() => 'g.region LIKE ?'), "g.region = 'World'"].join(' OR ');
  // what stands in for a region has to be in its language: a Polish-only
  // European disc wasn't sold in Australia
  const english = region === 'Australia' && oneEntryPerGame() ? 'AND COALESCE(g.english, 1) = 1' : '';
  return {
    sql: `(g.region LIKE ? OR ((${any}) ${english}))`,
    params: [region, ...included].map((r) => `%${r}%`),
  };
}

/** SQL for "this copy is from the region"; copies without a known region count too */
function copyFromRegion(region: string): Sql {
  if (!region) return { sql: '1', params: [] };
  const regions = [region, ...(REGION_INCLUDES[region] ?? []), 'World'];
  return {
    sql: `(g.region IS NULL OR ${regions.map(() => 'g.region LIKE ?').join(' OR ')})`,
    params: regions.map((r) => `%${r}%`),
  };
}

/** Sorts versions of a game by how well they suit a region. */
export function regionRank(region: string): Sql {
  const next = region === 'Australia' || region === 'Europe' ? ['Europe', 'USA'] : ['USA', 'Europe'];
  return {
    sql: `CASE WHEN ? <> '' AND g.region LIKE ? THEN 0 WHEN g.region LIKE ? THEN 1
      WHEN g.region = 'World' THEN 2 WHEN g.region LIKE ? THEN 3 ELSE 4 END`,
    params: [region, `%${region}%`, ...next.map((r) => `%${r}%`)],
  };
}

/**
 * "WITH listed AS (…)" — the games to show for a region ('' = all). Normally
 * that's one entry per game: the version you own (each one, if several), else
 * the one you want, else the best one for the region. Demos, homebrew, pirates
 * and re-releases are left out unless owned or wanted.
 *
 * Columns: all of games, plus have (0/1), several (1 = more than one owned
 * version, so they need their full names) and local (1 = the game came out in the
 * region, even if the version you own is another region's).
 */
export function listedGames(region: string, systemId?: string): Sql {
  const inRegion = regionClause(region);
  const copy = copyFromRegion(region);
  const system: Sql = systemId
    ? { sql: 'g.system_id = ?', params: [systemId] }
    : { sql: '1', params: [] };

  if (!oneEntryPerGame()) {
    return {
      sql: `WITH listed AS (
        SELECT g.*, ${OWNED} AS have, 1 AS several, ${copy.sql} AS local FROM games g
        WHERE ${system.sql} AND (${inRegion.sql} OR ${OWNED}))`,
      params: [...copy.params, ...system.params, ...inRegion.params],
    };
  }
  const rank = regionRank(region || defaultRegion());
  return {
    sql: `WITH eligible AS (
        SELECT g.*, ${OWNED} AS have,
          (${copy.sql} OR (COALESCE(g.extra, 0) = 0 AND ${inRegion.sql})) AS released
        FROM games g
        WHERE ${system.sql}
          AND ((COALESCE(g.extra, 0) = 0 AND ${inRegion.sql}) OR g.monitored = 1 OR ${OWNED})
      ), ranked AS (
        SELECT g.*,
          ROW_NUMBER() OVER (
            PARTITION BY g.system_id, COALESCE(g.title, g.name)
            ORDER BY g.have DESC, g.monitored DESC, g.extra, ${rank.sql}, g.quality DESC, g.name
          ) AS pick,
          SUM(g.have) OVER (PARTITION BY g.system_id, COALESCE(g.title, g.name)) > 1 AS several,
          MAX(g.released) OVER (PARTITION BY g.system_id, COALESCE(g.title, g.name)) AS local
        FROM eligible g
      ), listed AS (SELECT * FROM ranked WHERE have = 1 OR pick = 1)`,
    params: [
      ...copy.params,
      ...inRegion.params,
      ...system.params,
      ...inRegion.params,
      ...rank.params,
    ],
  };
}

/** Adds a game to the wanted list, or removes every version of it. */
export function setMonitored(gameId: number, monitored: boolean): boolean {
  if (!monitored && oneEntryPerGame()) {
    const result = db
      .prepare(
        `UPDATE games SET monitored = 0 WHERE id = ?1 OR (system_id, title) =
           (SELECT system_id, title FROM games WHERE id = ?1)`,
      )
      .run(gameId);
    return result.changes > 0;
  }
  return (
    db.prepare('UPDATE games SET monitored = ? WHERE id = ?').run(monitored ? 1 : 0, gameId)
      .changes > 0
  );
}
