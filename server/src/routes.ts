import { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { db, getSetting, setSetting, getJsonSetting } from './db.js';
import { config } from './config.js';
import { SYSTEM_DEFS, systemById, systemForFolder } from './systems.js';
import { scanStatus } from './scanner.js';
import { biosDir } from './bios.js';
import { listedGames, oneEntryPerGame, setMonitored } from './gameList.js';
import { shortName } from './titles.js';
import { rerunTask, runTask } from './tasks.js';
import { downloadsDir, version } from './monitor.js';
import { syncDat } from './datSync.js';
import { matchSystem } from './matcher.js';
import { getArtwork, getSystemArt } from './artwork.js';
import { searchAll, testIndexer, SearchResult } from './indexers.js';
import { listClients, testClient, ClientRow } from './downloadClients.js';
import { grabRelease } from './queue.js';

/** A–Z bucket for the jump bar; everything that isn't a plain letter is "#" */
const LETTER = `CASE WHEN upper(substr(g.name, 1, 1)) BETWEEN 'A' AND 'Z'
  THEN upper(substr(g.name, 1, 1)) ELSE '#' END`;

/** hours between automatic rescans; 0 = only at startup */
const SCAN_INTERVALS = [0, 1, 6, 12, 24, 168];

const GAME_FILTERS: Record<string, string> = {
  have: 'g.have = 1',
  missing: 'g.have = 0',
  wanted: 'g.monitored = 1',
};

export function registerRoutes(app: FastifyInstance) {
  // ------------------------------------------------------------- status

  app.get('/api/status', async () => ({
    app: 'ROMicle',
    version,
    romsDir: config.romsDir,
    romsDirExists: fs.existsSync(config.romsDir),
    scan: scanStatus,
  }));

  app.post('/api/scan', async () => {
    void runTask('scan');
    return { started: true };
  });

  // ------------------------------------------------------------ systems

  app.get('/api/systems', async () => {
    // the same numbers as the system's own page shows when it opens
    const list = listedGames(getSetting('defaultRegion') ?? '');
    return db
      .prepare(
        `${list.sql}
         SELECT s.id, s.name, s.folder, s.dat_synced_at AS datSyncedAt,
           COUNT(g.id) AS total,
           COALESCE(SUM(g.have), 0) AS have,
           COALESCE(SUM(g.monitored = 1 AND g.have = 0), 0) AS wanted,
           (SELECT COUNT(*) FROM unmatched_files u WHERE u.system_id = s.id) AS unmatched
         FROM systems s LEFT JOIN listed g ON g.system_id = s.id
         WHERE s.folder IS NOT NULL
         GROUP BY s.id
         ORDER BY s.name`,
      )
      .all(...list.params);
  });

  app.get('/api/systems/defs', async () => {
    const added = new Set(
      (db.prepare('SELECT id FROM systems WHERE folder IS NOT NULL').all() as { id: string }[]).map(
        (r) => r.id,
      ),
    );
    return SYSTEM_DEFS.map((d) => ({ id: d.id, name: d.name, added: added.has(d.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  // add a system to the library: reuse a matching folder or create one,
  // then pull its game database
  app.post<{ Body: { systemId?: string } }>('/api/systems', async (req, reply) => {
    const def = systemById(String(req.body?.systemId ?? ''));
    if (!def) return reply.code(400).send({ error: 'Unknown systemId' });
    if (!fs.existsSync(config.romsDir)) {
      return reply.code(400).send({ error: `ROM folder not found: ${config.romsDir}` });
    }

    const overrides = getJsonSetting<Record<string, string>>('folderOverrides', {});
    let folder: string | null = null;
    for (const entry of fs.readdirSync(config.romsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const mapped = overrides[entry.name]
        ? systemById(overrides[entry.name])
        : systemForFolder(entry.name);
      if (mapped?.id === def.id) {
        folder = entry.name;
        break;
      }
    }
    if (!folder) {
      folder = def.id;
      fs.mkdirSync(path.join(config.romsDir, folder), { recursive: true });
    }

    db.prepare(
      `INSERT INTO systems (id, name, folder) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET folder = excluded.folder, name = excluded.name`,
    ).run(def.id, def.name, folder);

    const dat = await syncDat(def);
    matchSystem(def.id);
    void runTask('scan');
    return { id: def.id, folder, dat };
  });

  app.get<{ Params: { id: string } }>('/api/system-art/:id', async (req, reply) => {
    const local = await getSystemArt(req.params.id);
    if (!local) return reply.code(404).send();
    reply.header('Cache-Control', 'public, max-age=604800');
    reply.type('image/png');
    return reply.send(fs.createReadStream(local));
  });

  app.post<{ Params: { id: string } }>('/api/systems/:id/refresh-dat', async (req, reply) => {
    const def = systemById(req.params.id);
    if (!def) return reply.code(404).send({ error: 'Unknown system' });
    const result = await syncDat(def);
    if ('error' in result) return reply.code(502).send(result);
    matchSystem(def.id);
    return result;
  });

  // -------------------------------------------------------------- games

  app.get<{
    Params: { id: string };
    Querystring: {
      filter?: string;
      search?: string;
      region?: string;
      limit?: string;
      offset?: string;
      letter?: string;
    };
  }>('/api/systems/:id/games', async (req, reply) => {
    const systemId = req.params.id;
    if (!systemById(systemId)) return reply.code(404).send({ error: 'Unknown system' });

    const filter = req.query.filter ?? 'all';
    const search = (req.query.search ?? '').trim();
    const region = (req.query.region ?? '').trim();
    const limit = Math.min(Number(req.query.limit ?? 100), 500);
    let offset = Math.max(Number(req.query.offset ?? 0), 0);

    const list = listedGames(region, systemId);
    const where: string[] = ['1'];
    const params: unknown[] = [...list.params];
    if (search) {
      where.push('g.name LIKE ?');
      params.push(`%${search}%`);
    }

    // totals for every tab, before narrowing to the selected one
    const counts = db
      .prepare(
        `${list.sql}
         SELECT COUNT(*) AS "all", COALESCE(SUM(g.have), 0) AS have,
           COALESCE(SUM(g.have = 0), 0) AS missing,
           COALESCE(SUM(g.monitored), 0) AS wanted
         FROM listed g WHERE ${where.join(' AND ')}`,
      )
      .get(...(params as [])) as Record<'all' | 'have' | 'missing' | 'wanted', number>;

    if (GAME_FILTERS[filter]) where.push(GAME_FILTERS[filter]);
    const whereSql = where.join(' AND ');

    // '#' sorts before A, so this is also the order games are listed in
    const letters = db
      .prepare(
        `${list.sql}
         SELECT ${LETTER} AS letter, COUNT(*) AS count
         FROM listed g WHERE ${whereSql} GROUP BY 1 ORDER BY 1`,
      )
      .all(...(params as [])) as { letter: string; count: number }[];
    const total = letters.reduce((n, l) => n + l.count, 0);

    // jump: start at the first game of this letter (or the next one that has any)
    const letter = req.query.letter;
    if (letter) {
      offset = letters.filter((l) => l.letter < letter).reduce((n, l) => n + l.count, 0);
    }

    const rows = db
      .prepare(
        `${list.sql}
         SELECT g.id, g.name, g.region, g.monitored, g.have, g.several
         FROM listed g WHERE ${whereSql}
         ORDER BY ${LETTER}, g.name COLLATE NOCASE, g.id LIMIT ? OFFSET ?`,
      )
      .all(...(params as []), limit, offset) as { name: string; several: number }[];
    const records = rows.map(({ several, ...game }) => ({
      ...game,
      label: several ? game.name : shortName(game.name),
    }));

    return { total, limit, offset, records, letters, counts };
  });

  // distinct region tokens for a system ("USA, Europe" → USA + Europe)
  app.get<{ Params: { id: string } }>('/api/systems/:id/regions', async (req) => {
    const rows = db
      .prepare(
        'SELECT DISTINCT region FROM games WHERE system_id = ? AND region IS NOT NULL',
      )
      .all(req.params.id) as { region: string }[];
    const tokens = new Set<string>();
    for (const row of rows) {
      for (const token of row.region.split(',')) {
        const t = token.trim();
        if (t) tokens.add(t);
      }
    }
    return [...tokens].sort();
  });

  app.get<{ Params: { id: string } }>('/api/systems/:id/unmatched', async (req) => {
    return db
      .prepare(
        `SELECT id, path, filename, size, crc32 FROM unmatched_files
         WHERE system_id = ? ORDER BY filename`,
      )
      .all(req.params.id);
  });

  app.put<{ Params: { id: string }; Body: { monitored: boolean } }>(
    '/api/games/:id/monitored',
    async (req, reply) => {
      const found = setMonitored(Number(req.params.id), !!req.body?.monitored);
      if (!found) return reply.code(404).send({ error: 'Unknown game' });
      return { ok: true };
    },
  );

  app.put<{ Params: { id: string }; Body: { monitored: boolean; region?: string } }>(
    '/api/systems/:id/monitor-missing',
    async (req) => {
      const list = listedGames((req.body?.region ?? '').trim(), req.params.id);
      // removing covers every version of the games shown
      const sql = req.body?.monitored
        ? `${list.sql} UPDATE games SET monitored = 1
             WHERE id IN (SELECT id FROM listed WHERE have = 0)`
        : `${list.sql} UPDATE games SET monitored = 0
             WHERE system_id = ? AND monitored = 1
               AND (id IN (SELECT id FROM listed WHERE have = 0)
                 OR (${oneEntryPerGame() ? 1 : 0} AND title IN (SELECT title FROM listed WHERE have = 0)))`;
      const params = req.body?.monitored ? list.params : [...list.params, req.params.id];
      const result = db.prepare(sql).run(...params);
      return { changed: result.changes };
    },
  );

  app.get('/api/wanted', async () => {
    const list = listedGames(getSetting('defaultRegion') ?? '');
    return db
      .prepare(
        `${list.sql}
         SELECT g.id, g.name, g.region, g.system_id AS systemId, s.name AS systemName
         FROM listed g JOIN systems s ON s.id = g.system_id
         WHERE g.monitored = 1 AND g.have = 0
         ORDER BY s.name, g.name`,
      )
      .all(...list.params);
  });

  // ------------------------------------------------------------ artwork

  app.get<{ Params: { gameId: string } }>('/api/artwork/:gameId', async (req, reply) => {
    const local = await getArtwork(Number(req.params.gameId));
    if (!local) return reply.code(404).send();
    reply.header('Cache-Control', 'public, max-age=604800');
    reply.type(local.endsWith('.jpg') ? 'image/jpeg' : 'image/png');
    return reply.send(fs.createReadStream(local));
  });

  // ------------------------------------------------------------- search

  app.get<{ Querystring: { gameId?: string; q?: string } }>(
    '/api/search',
    async (req, reply) => {
      let query = (req.query.q ?? '').trim();
      let gameId: number | null = null;
      if (req.query.gameId) {
        gameId = Number(req.query.gameId);
        const game = db
          .prepare('SELECT name, system_id FROM games WHERE id = ?')
          .get(gameId) as { name: string; system_id: string } | undefined;
        if (!game) return reply.code(404).send({ error: 'Unknown game' });
        if (!query) {
          const clean = game.name.replace(/[([][^)\]]*[)\]]/g, '').trim();
          query = `${clean} ${game.system_id}`;
        }
      }
      if (!query) return reply.code(400).send({ error: 'q or gameId required' });
      const { results, errors } = await searchAll(query);
      return { query, results, errors };
    },
  );

  app.post<{ Body: { release: SearchResult; gameId?: number } }>(
    '/api/grab',
    async (req, reply) => {
      try {
        const row = await grabRelease(req.body.release, req.body.gameId ?? null);
        return row;
      } catch (err) {
        return reply
          .code(502)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  // -------------------------------------------------------- queue/history

  app.get('/api/queue', async () => {
    return db
      .prepare(
        `SELECT q.*, g.name AS gameName, g.system_id AS systemId
         FROM queue q LEFT JOIN games g ON g.id = q.game_id
         ORDER BY q.added_at DESC LIMIT 200`,
      )
      .all();
  });

  app.delete<{ Params: { id: string } }>('/api/queue/:id', async (req) => {
    db.prepare('DELETE FROM queue WHERE id = ?').run(Number(req.params.id));
    return { ok: true };
  });

  app.get('/api/history', async () => {
    return db
      .prepare('SELECT * FROM history ORDER BY id DESC LIMIT 200')
      .all();
  });

  // ----------------------------------------------------------- indexers

  app.get('/api/indexers', async () =>
    db.prepare('SELECT * FROM indexers ORDER BY name').all(),
  );

  app.post<{ Body: Record<string, unknown> }>('/api/indexers', async (req, reply) => {
    const b = req.body ?? {};
    if (!b.name || !b.url || (b.type !== 'newznab' && b.type !== 'torznab')) {
      return reply.code(400).send({ error: 'name, url and type (newznab|torznab) are required' });
    }
    const result = db
      .prepare(
        'INSERT INTO indexers (name, type, url, api_key, categories, enabled) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        String(b.name),
        String(b.type),
        String(b.url),
        b.apiKey ? String(b.apiKey) : null,
        b.categories ? String(b.categories) : null,
        b.enabled === false ? 0 : 1,
      );
    return db.prepare('SELECT * FROM indexers WHERE id = ?').get(result.lastInsertRowid as number);
  });

  app.put<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/indexers/:id',
    async (req, reply) => {
      const b = req.body ?? {};
      const result = db
        .prepare(
          'UPDATE indexers SET name = ?, type = ?, url = ?, api_key = ?, categories = ?, enabled = ? WHERE id = ?',
        )
        .run(
          String(b.name),
          String(b.type),
          String(b.url),
          b.apiKey ? String(b.apiKey) : null,
          b.categories ? String(b.categories) : null,
          b.enabled === false ? 0 : 1,
          Number(req.params.id),
        );
      if (result.changes === 0) return reply.code(404).send({ error: 'Unknown indexer' });
      return db.prepare('SELECT * FROM indexers WHERE id = ?').get(Number(req.params.id));
    },
  );

  app.delete<{ Params: { id: string } }>('/api/indexers/:id', async (req) => {
    db.prepare('DELETE FROM indexers WHERE id = ?').run(Number(req.params.id));
    return { ok: true };
  });

  app.post<{ Body: Record<string, unknown> }>('/api/indexers/test', async (req, reply) => {
    const b = req.body ?? {};
    try {
      await testIndexer({
        name: String(b.name ?? 'test'),
        type: b.type === 'torznab' ? 'torznab' : 'newznab',
        url: String(b.url ?? ''),
        api_key: b.apiKey ? String(b.apiKey) : null,
        categories: null,
      });
      return { ok: true };
    } catch (err) {
      return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ----------------------------------------------------- download clients

  app.get('/api/clients', async () =>
    db.prepare('SELECT * FROM download_clients ORDER BY name').all(),
  );

  app.post<{ Body: Record<string, unknown> }>('/api/clients', async (req, reply) => {
    const b = req.body ?? {};
    if (!b.name || !b.host || (b.type !== 'sabnzbd' && b.type !== 'qbittorrent')) {
      return reply
        .code(400)
        .send({ error: 'name, host and type (sabnzbd|qbittorrent) are required' });
    }
    const result = db
      .prepare(
        `INSERT INTO download_clients (name, type, host, api_key, username, password, category, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        String(b.name),
        String(b.type),
        String(b.host),
        b.apiKey ? String(b.apiKey) : null,
        b.username ? String(b.username) : null,
        b.password ? String(b.password) : null,
        b.category ? String(b.category) : 'romicle',
        b.enabled === false ? 0 : 1,
      );
    return db
      .prepare('SELECT * FROM download_clients WHERE id = ?')
      .get(result.lastInsertRowid as number);
  });

  app.put<{ Params: { id: string }; Body: Record<string, unknown> }>(
    '/api/clients/:id',
    async (req, reply) => {
      const b = req.body ?? {};
      const result = db
        .prepare(
          `UPDATE download_clients SET name = ?, type = ?, host = ?, api_key = ?,
             username = ?, password = ?, category = ?, enabled = ? WHERE id = ?`,
        )
        .run(
          String(b.name),
          String(b.type),
          String(b.host),
          b.apiKey ? String(b.apiKey) : null,
          b.username ? String(b.username) : null,
          b.password ? String(b.password) : null,
          b.category ? String(b.category) : 'romicle',
          b.enabled === false ? 0 : 1,
          Number(req.params.id),
        );
      if (result.changes === 0) return reply.code(404).send({ error: 'Unknown client' });
      return db
        .prepare('SELECT * FROM download_clients WHERE id = ?')
        .get(Number(req.params.id));
    },
  );

  app.delete<{ Params: { id: string } }>('/api/clients/:id', async (req) => {
    db.prepare('DELETE FROM download_clients WHERE id = ?').run(Number(req.params.id));
    return { ok: true };
  });

  app.post<{ Body: Record<string, unknown> }>('/api/clients/test', async (req, reply) => {
    const b = req.body ?? {};
    const client: ClientRow = {
      id: Number(b.id ?? 0),
      name: String(b.name ?? 'test'),
      type: b.type === 'qbittorrent' ? 'qbittorrent' : 'sabnzbd',
      host: String(b.host ?? ''),
      api_key: b.apiKey ? String(b.apiKey) : null,
      username: b.username ? String(b.username) : null,
      password: b.password ? String(b.password) : null,
      category: b.category ? String(b.category) : 'romicle',
      enabled: 1,
    };
    try {
      await testClient(client);
      return { ok: true };
    } catch (err) {
      return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ----------------------------------------------------------- settings

  app.get('/api/settings', async () => ({
    romsDir: config.romsDir,
    downloadsDir: downloadsDir(),
    biosDir: getSetting('biosDir') ?? '',
    oneEntryPerGame: oneEntryPerGame(),
    renameImports: getSetting('renameImports') !== 'false',
    scanIntervalHours: Number(getSetting('scanIntervalHours') ?? 0) || 0,
    defaultRegion: getSetting('defaultRegion') ?? '',
    folderOverrides: getJsonSetting<Record<string, string>>('folderOverrides', {}),
    remotePathMappings: getJsonSetting<{ remote: string; local: string }[]>(
      'remotePathMappings',
      [],
    ),
  }));

  // folders in the ROM library and the system each one belongs to
  app.get('/api/folders', async () => {
    if (!fs.existsSync(config.romsDir)) return [];
    const bios = biosDir();
    return fs
      .readdirSync(config.romsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && path.join(config.romsDir, entry.name) !== bios)
      .map((entry) => ({ folder: entry.name, detected: systemForFolder(entry.name)?.id ?? null }))
      .sort((a, b) => a.folder.localeCompare(b.folder));
  });

  app.put<{ Body: Record<string, unknown> }>('/api/settings', async (req) => {
    const b = req.body ?? {};
    if (typeof b.downloadsDir === 'string') setSetting('downloadsDir', b.downloadsDir);
    if (typeof b.biosDir === 'string' && b.biosDir.trim() !== (getSetting('biosDir') ?? '')) {
      setSetting('biosDir', b.biosDir.trim());
      void rerunTask('bios');
    }
    if (typeof b.defaultRegion === 'string') setSetting('defaultRegion', b.defaultRegion);
    if (typeof b.oneEntryPerGame === 'boolean') {
      setSetting('oneEntryPerGame', String(b.oneEntryPerGame));
    }
    if (typeof b.renameImports === 'boolean') {
      setSetting('renameImports', String(b.renameImports));
    }
    if (SCAN_INTERVALS.includes(b.scanIntervalHours as number)) {
      setSetting('scanIntervalHours', String(b.scanIntervalHours));
    }
    if (b.folderOverrides && typeof b.folderOverrides === 'object') {
      const before = getSetting('folderOverrides') ?? '{}';
      const after = JSON.stringify(b.folderOverrides);
      setSetting('folderOverrides', after);
      if (after !== before) void rerunTask('scan');
    }
    if (Array.isArray(b.remotePathMappings)) {
      setSetting('remotePathMappings', JSON.stringify(b.remotePathMappings));
    }
    return { ok: true };
  });
}
