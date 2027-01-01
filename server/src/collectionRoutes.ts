import { FastifyInstance, FastifyReply } from 'fastify';
import {
  addGames,
  allCollections,
  bytesIn,
  CollectionRow,
  coversOf,
  gameIdsIn,
  gamesIn,
  getCollection,
  removeGames,
  suggest,
  SUGGESTION_KINDS,
  SuggestionKind,
  systemsIn,
  usableBytes,
} from './collections.js';
import {
  cancelCopy,
  copyJob,
  listDrives,
  renameShare,
  shareInfo,
  startCopy,
  startSharing,
  stopSharing,
  syncShare,
  syncShareSoon,
  zipCollection,
} from './collectionFiles.js';
import { db } from './db.js';
import { errorText } from './log.js';

const MAX_CARD = 1e15;

function summary(c: CollectionRow) {
  const systems = systemsIn(c.id);
  return {
    id: c.id,
    name: c.name,
    cardBytes: c.card_bytes,
    usableBytes: usableBytes(c.card_bytes),
    bytes: bytesIn(c.id),
    games: systems.reduce((n, s) => n + s.games, 0),
    systems,
    covers: coversOf(c.id),
    share: shareInfo(c),
  };
}

const readName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 80) : '');

/** undefined = not a valid size */
function readCard(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === 'number' && value > 0 && value <= MAX_CARD ? Math.round(value) : undefined;
}

const readIds = (value: unknown) =>
  Array.isArray(value) ? value.filter((id): id is number => Number.isInteger(id)) : [];

const nameTaken = (name: string, except = 0) =>
  !!db.prepare('SELECT 1 FROM collections WHERE name = ? COLLATE NOCASE AND id <> ?').get(name, except);

/** Routes behind the Collections pages. */
export function registerCollectionRoutes(app: FastifyInstance) {
  type ById = { Params: { id: string } };
  const find = (id: string, reply: FastifyReply) => {
    const collection = getCollection(Number(id));
    if (!collection) reply.code(404).send({ error: 'This collection no longer exists' });
    return collection;
  };
  const withIds = (id: number) => ({ collection: summary(getCollection(id)!), gameIds: gameIdsIn(id) });

  app.get('/api/collections', async () => allCollections().map(summary));

  app.post<{ Body: { name?: unknown; cardBytes?: unknown } }>('/api/collections', async (req, reply) => {
    const name = readName(req.body?.name);
    const card = readCard(req.body?.cardBytes ?? null);
    if (!name) return reply.code(400).send({ error: 'Give the collection a name' });
    if (card === undefined) return reply.code(400).send({ error: 'Choose a size' });
    if (nameTaken(name)) return reply.code(409).send({ error: `There's already a collection called ${name}` });
    const { lastInsertRowid } = db
      .prepare('INSERT INTO collections (name, card_bytes) VALUES (?, ?)')
      .run(name, card);
    return summary(getCollection(Number(lastInsertRowid))!);
  });

  app.get<ById>('/api/collections/:id', async (req, reply) => {
    const c = find(req.params.id, reply);
    return c ? { ...withIds(c.id), list: gamesIn(c.id) } : reply;
  });

  app.put<ById & { Body: { name?: unknown; cardBytes?: unknown; shared?: unknown } }>(
    '/api/collections/:id',
    async (req, reply) => {
      const c = find(req.params.id, reply);
      if (!c) return reply;
      const b = req.body ?? {};
      if (b.name !== undefined) {
        const name = readName(b.name);
        if (!name) return reply.code(400).send({ error: 'Give the collection a name' });
        if (nameTaken(name, c.id)) {
          return reply.code(409).send({ error: `There's already a collection called ${name}` });
        }
        if (name !== c.name) {
          try {
            await renameShare(c.id, name);
          } catch (err) {
            return reply.code(500).send({ error: `Couldn't rename its network folder: ${errorText(err)}` });
          }
          db.prepare('UPDATE collections SET name = ? WHERE id = ?').run(name, c.id);
        }
      }
      if (b.cardBytes !== undefined) {
        const card = readCard(b.cardBytes);
        if (card === undefined) return reply.code(400).send({ error: 'Choose a size' });
        db.prepare('UPDATE collections SET card_bytes = ? WHERE id = ?').run(card, c.id);
      }
      try {
        if (b.shared === true) await (c.folder ? void syncShare(c.id) : startSharing(getCollection(c.id)!));
        if (b.shared === false) await stopSharing(c.id);
      } catch (err) {
        return reply.code(500).send({ error: errorText(err) });
      }
      return summary(getCollection(c.id)!);
    },
  );

  app.delete<ById>('/api/collections/:id', async (req, reply) => {
    const c = find(req.params.id, reply);
    if (!c) return reply;
    if (copyJob()?.collectionId === c.id) cancelCopy();
    try {
      await stopSharing(c.id);
    } catch (err) {
      return reply.code(500).send({ error: `Couldn't remove its network folder: ${errorText(err)}` });
    }
    db.prepare('DELETE FROM collections WHERE id = ?').run(c.id);
    return { ok: true };
  });

  app.post<ById & { Body: { ids?: unknown } }>('/api/collections/:id/add', async (req, reply) => {
    const c = find(req.params.id, reply);
    if (!c) return reply;
    const result = addGames(c, readIds(req.body?.ids));
    if (result.added > 0) syncShareSoon(c.id);
    return { ...withIds(c.id), ...result };
  });

  app.post<ById & { Body: { ids?: unknown } }>('/api/collections/:id/remove', async (req, reply) => {
    const c = find(req.params.id, reply);
    if (!c) return reply;
    removeGames(c.id, readIds(req.body?.ids));
    syncShareSoon(c.id);
    return withIds(c.id);
  });

  app.post<ById & { Body: Record<string, unknown> }>('/api/collections/:id/suggest', async (req, reply) => {
    const c = find(req.params.id, reply);
    if (!c) return reply;
    const b = req.body ?? {};
    const usable = usableBytes(c.card_bytes);
    const left = usable === null ? Infinity : Math.max(0, usable - bytesIn(c.id));
    const asked = typeof b.bytes === 'number' && b.bytes > 0 ? b.bytes : Infinity;
    const bytes = Math.min(left, asked);
    const max = Number.isInteger(b.max) && (b.max as number) > 0 ? (b.max as number) : null;
    if (bytes === Infinity && max === null) {
      return reply.code(400).send({ error: 'Say how much space to fill, or how many games you want' });
    }
    return suggest(c.id, {
      kind: SUGGESTION_KINDS.includes(b.kind as SuggestionKind) ? (b.kind as SuggestionKind) : 'popular',
      systems: Array.isArray(b.systems) ? b.systems.map(String) : [],
      spread: b.spread === true,
      deep: b.deep === true,
      bytes,
      max,
    });
  });

  // ---------------------------------------------------------- getting it out

  app.get<ById>('/api/collections/:id/zip', async (req, reply) => {
    const c = find(req.params.id, reply);
    if (!c) return reply;
    const zip = await zipCollection(c.id);
    if (!zip) return reply.code(409).send({ error: 'There are no files in this collection' });
    reply.raw.on('close', zip.stop);
    const ascii = c.name.replace(/[^\w .()-]/g, '_');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${ascii}.zip"; filename*=UTF-8''${encodeURIComponent(`${c.name}.zip`).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}`,
    );
    reply.header('Content-Length', zip.size);
    return reply.type('application/zip').send(zip.stream);
  });

  app.get('/api/drives', async () => ({ ...(await listDrives()), job: copyJob() }));

  app.post<ById & { Body: { drive?: unknown; folder?: unknown } }>(
    '/api/collections/:id/copy',
    async (req, reply) => {
      const c = find(req.params.id, reply);
      if (!c) return reply;
      try {
        return await startCopy(c, String(req.body?.drive ?? ''), String(req.body?.folder ?? ''));
      } catch (err) {
        return reply.code(409).send({ error: errorText(err) });
      }
    },
  );

  app.post('/api/drives/cancel', async () => {
    cancelCopy();
    return { ok: true };
  });
}
