import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { db, addHistory, getJsonSetting, getSetting } from './db.js';
import { config } from './config.js';
import { systemById, ARCHIVE_EXTENSIONS } from './systems.js';
import { SearchResult } from './indexers.js';
import {
  ClientRow,
  clientForProtocol,
  listClients,
  qbitAddUrl,
  qbitTorrents,
  sabAddUrl,
  sabStatuses,
} from './downloadClients.js';
import { setMonitored } from './gameList.js';
import { runTask } from './tasks.js';
import { errorText, log } from './log.js';

export interface QueueRow {
  id: number;
  game_id: number | null;
  title: string;
  protocol: 'usenet' | 'torrent';
  client_id: number;
  external_id: string | null;
  status: string;
  progress: number;
  size: number | null;
  added_at: string;
  completed_at: string | null;
  error: string | null;
}

interface GameInfo {
  id: number;
  name: string;
  system_id: string;
}

function gameInfo(gameId: number): GameInfo | undefined {
  return db
    .prepare('SELECT id, name, system_id FROM games WHERE id = ?')
    .get(gameId) as GameInfo | undefined;
}

export async function grabRelease(release: SearchResult, gameId: number | null): Promise<QueueRow> {
  const client = clientForProtocol(release.protocol);
  if (!client) {
    throw new Error(
      release.protocol === 'usenet'
        ? 'No enabled SABnzbd download client configured'
        : 'No enabled qBittorrent download client configured',
    );
  }

  let externalId: string | null = null;
  if (client.type === 'sabnzbd') {
    externalId = await sabAddUrl(client, release.downloadUrl, release.title);
  } else {
    await qbitAddUrl(client, release.downloadUrl);
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO queue (game_id, title, protocol, client_id, external_id, status, progress, size, added_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?)`,
    )
    .run(gameId, release.title, release.protocol, client.id, externalId, release.size, now);

  log.info('Downloads', `Sent to ${client.name}: ${release.title}`);
  const game = gameId != null ? gameInfo(gameId) : undefined;
  addHistory('grabbed', {
    gameId,
    gameName: game?.name ?? null,
    systemId: game?.system_id ?? null,
    data: { title: release.title, indexer: release.indexer, protocol: release.protocol },
  });

  return db
    .prepare('SELECT * FROM queue WHERE id = ?')
    .get(result.lastInsertRowid as number) as unknown as QueueRow;
}

const ACTIVE_STATUSES = ['queued', 'downloading', 'completed'];

function activeRows(): QueueRow[] {
  return db
    .prepare(
      `SELECT * FROM queue WHERE status IN ('queued', 'downloading', 'completed') ORDER BY added_at`,
    )
    .all() as unknown as QueueRow[];
}

// clients that failed their last poll — so an outage is logged once, not every 15s
const unreachable = new Set<number>();

export async function pollQueue(): Promise<void> {
  const rows = activeRows();
  if (rows.length === 0) return;

  const clients = new Map<number, ClientRow>(listClients().map((c) => [c.id, c]));

  const byClient = new Map<number, QueueRow[]>();
  for (const row of rows) {
    const list = byClient.get(row.client_id) ?? [];
    list.push(row);
    byClient.set(row.client_id, list);
  }

  for (const [clientId, clientRows] of byClient) {
    const client = clients.get(clientId);
    if (!client) continue;
    try {
      if (client.type === 'sabnzbd') await pollSab(client, clientRows);
      else await pollQbit(client, clientRows);
      if (unreachable.delete(clientId)) log.info('Downloads', `${client.name} is responding again`);
    } catch (err) {
      // client unreachable — leave statuses as-is until next poll
      if (!unreachable.has(clientId)) {
        unreachable.add(clientId);
        log.error('Downloads', `Checking ${client.name} failed: ${errorText(err)}`);
      }
    }
  }
}

async function pollSab(client: ClientRow, rows: QueueRow[]) {
  const statuses = await sabStatuses(client);
  const byId = new Map(statuses.map((s) => [s.externalId, s]));
  for (const row of rows) {
    if (!row.external_id) continue;
    const status = byId.get(row.external_id);
    if (!status) continue;
    if (status.status === 'failed') {
      markFailed(row, status.error ?? 'Download failed');
    } else if (status.status === 'completed' && row.status !== 'imported') {
      updateRow(row.id, { status: 'completed', progress: 100 });
      await importDownload({ ...row, status: 'completed' }, status.storage);
    } else if (status.status === 'downloading') {
      updateRow(row.id, { status: 'downloading', progress: status.progress });
    }
  }
}

async function pollQbit(client: ClientRow, rows: QueueRow[]) {
  const torrents = await qbitTorrents(client);

  // pair untracked torrents with queue rows that have no hash yet (oldest first)
  const knownHashes = new Set(rows.map((r) => r.external_id).filter(Boolean));
  const unmatchedTorrents = torrents
    .filter((t) => !knownHashes.has(t.hash))
    .sort((a, b) => a.added_on - b.added_on);
  for (const row of rows.filter((r) => r.protocol === 'torrent' && !r.external_id)) {
    const torrent = unmatchedTorrents.shift();
    if (!torrent) break;
    row.external_id = torrent.hash;
    db.prepare('UPDATE queue SET external_id = ? WHERE id = ?').run(torrent.hash, row.id);
  }

  const byHash = new Map(torrents.map((t) => [t.hash, t]));
  for (const row of rows) {
    if (!row.external_id) continue;
    const torrent = byHash.get(row.external_id);
    if (!torrent) continue;
    if (torrent.state === 'error' || torrent.state === 'missingFiles') {
      markFailed(row, `Torrent state: ${torrent.state}`);
    } else if (torrent.progress >= 1 && row.status !== 'imported') {
      updateRow(row.id, { status: 'completed', progress: 100 });
      await importDownload({ ...row, status: 'completed' }, torrent.content_path);
    } else if (torrent.progress < 1) {
      updateRow(row.id, { status: 'downloading', progress: torrent.progress * 100 });
    }
  }
}

function updateRow(id: number, fields: { status?: string; progress?: number; error?: string | null }) {
  if (fields.status !== undefined && fields.progress !== undefined) {
    db.prepare('UPDATE queue SET status = ?, progress = ? WHERE id = ?').run(
      fields.status,
      fields.progress,
      id,
    );
  } else if (fields.status !== undefined) {
    db.prepare('UPDATE queue SET status = ? WHERE id = ?').run(fields.status, id);
  }
  if (fields.error !== undefined) {
    db.prepare('UPDATE queue SET error = ? WHERE id = ?').run(fields.error, id);
  }
}

function markFailed(row: QueueRow, error: string) {
  db.prepare(
    `UPDATE queue SET status = 'failed', error = ?, completed_at = ? WHERE id = ?`,
  ).run(error, new Date().toISOString(), row.id);
  log.warn('Downloads', `Download failed: ${row.title} — ${error}`);
  const game = row.game_id != null ? gameInfo(row.game_id) : undefined;
  addHistory('downloadFailed', {
    gameId: row.game_id,
    gameName: game?.name ?? null,
    systemId: game?.system_id ?? null,
    data: { title: row.title, error },
  });
}

interface PathMapping {
  remote: string;
  local: string;
}

function mapRemotePath(remotePath: string): string {
  const mappings = getJsonSetting<PathMapping[]>('remotePathMappings', []);
  for (const m of mappings) {
    if (remotePath.startsWith(m.remote)) {
      return path.join(m.local, remotePath.slice(m.remote.length));
    }
  }
  return remotePath;
}

function downloadsDir(): string {
  return getSetting('downloadsDir') ?? '/downloads';
}

/** Find the completed download on our filesystem. */
function locateDownload(row: QueueRow, reportedPath: string | null, category: string): string | null {
  const candidates: string[] = [];
  if (reportedPath) {
    candidates.push(mapRemotePath(reportedPath));
    candidates.push(path.join(downloadsDir(), path.basename(reportedPath)));
    candidates.push(path.join(downloadsDir(), category, path.basename(reportedPath)));
  }
  candidates.push(path.join(downloadsDir(), category, row.title));
  candidates.push(path.join(downloadsDir(), row.title));
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function collectRomFiles(root: string, validExts: Set<string>): Promise<string[]> {
  const stat = await fsp.stat(root);
  if (stat.isFile()) {
    return validExts.has(path.extname(root).slice(1).toLowerCase()) ? [root] : [];
  }
  const out: string[] = [];
  const entries = await fsp.readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await collectRomFiles(full, validExts)));
    else if (validExts.has(path.extname(entry.name).slice(1).toLowerCase())) out.push(full);
  }
  return out;
}

async function importDownload(row: QueueRow, reportedPath: string | null): Promise<void> {
  const game = row.game_id != null ? gameInfo(row.game_id) : undefined;
  const systemId = game?.system_id;
  const def = systemId ? systemById(systemId) : undefined;
  if (!def || !game) {
    updateRow(row.id, { status: 'completed', error: 'No linked game — import manually' });
    return;
  }

  const clients = listClients();
  const client = clients.find((c) => c.id === row.client_id);
  const category = client?.category ?? 'romicle';

  const source = locateDownload(row, reportedPath, category);
  if (!source) {
    updateRow(row.id, {
      status: 'completed',
      error: `Download finished but not found under ${downloadsDir()} — check path mappings`,
    });
    return;
  }

  const systemRow = db.prepare('SELECT folder FROM systems WHERE id = ?').get(def.id) as
    | { folder: string | null }
    | undefined;
  const targetDir = path.join(config.romsDir, systemRow?.folder ?? def.id);
  await fsp.mkdir(targetDir, { recursive: true });

  const validExts = new Set([...def.extensions, ...ARCHIVE_EXTENSIONS]);
  const files = await collectRomFiles(source, validExts);
  if (files.length === 0) {
    updateRow(row.id, { status: 'completed', error: 'No rom files found in completed download' });
    return;
  }

  const rename = getSetting('renameImports') !== 'false';
  for (const file of files) {
    // single-file releases get renamed to the canonical No-Intro name so the
    // rescan matches them; multi-file sets (cue/bin) keep their names intact.
    const target =
      rename && files.length === 1
        ? `${game.name}${path.extname(file).toLowerCase()}`
        : path.basename(file);
    // copy (not move): torrents keep seeding from the original
    await fsp.copyFile(file, path.join(targetDir, target));
  }

  db.prepare(
    `UPDATE queue SET status = 'imported', progress = 100, completed_at = ?, error = NULL WHERE id = ?`,
  ).run(new Date().toISOString(), row.id);
  log.info('Downloads', `Imported ${game.name} (${def.name})`);
  addHistory('imported', {
    gameId: game.id,
    gameName: game.name,
    systemId: def.id,
    data: { title: row.title, files: files.map((f) => path.basename(f)) },
  });

  // un-monitor the game now that we have it, then rescan to pick the file up
  setMonitored(game.id, false);
  void runTask('scan');
}
