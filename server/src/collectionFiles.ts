import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import { CollectionRow, getCollection } from './collections.js';
import { config } from './config.js';
import { db } from './db.js';
import { errorText, log } from './log.js';
import { diskInfo } from './monitor.js';
import { extOf } from './scanner.js';
import { systemById } from './systems.js';

/** Folder names EmuDeck and ES-DE use, where they differ from ours. */
const EMUDECK_FOLDERS: Record<string, string> = {
  '3ds': 'n3ds',
  gamecube: 'gc',
  lynx: 'atarilynx',
  jaguar: 'atarijaguar',
  sg1000: 'sg-1000',
  cdi: 'cdimono1',
  xbox360: 'xbox360/roms',
};

// ---------------------------------------------------------- what goes in it

export interface PlannedFile {
  source: string;
  /** e.g. "snes/Super Metroid (Japan, USA).sfc" */
  target: string;
  size: number;
  mtime: number;
}

/** Names that memory cards and Windows accept too. */
const safeName = (name: string) =>
  name.replace(/[<>:"\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '_';
const safePath = (rel: string) => rel.split('/').map(safeName).join('/');

const inside = (dir: string, file: string) => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** The track files that a .cue or .gdi lists, or the discs in an .m3u. */
export function listedIn(ext: string, text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let m: RegExpMatchArray | null = null;
    if (ext === 'cue') m = line.match(/^\s*FILE\s+(?:"([^"]+)"|(\S+))/i);
    else if (ext === 'gdi') m = line.match(/^\s*\d+\s+\d+\s+\d+\s+\d+\s+(?:"([^"]+)"|(\S+))/);
    else if (!line.startsWith('#')) m = line.match(/^\s*(.+?)\s*$/);
    const name = m?.[1] ?? m?.[2];
    if (name) names.push(name);
  }
  return names;
}

async function readList(file: string): Promise<string[]> {
  try {
    const { size } = await fsp.stat(file);
    return size > 1024 * 1024 ? [] : listedIn(extOf(file), await fsp.readFile(file, 'utf8'));
  } catch {
    return [];
  }
}

/** Every file of a collection that exists, and where it goes. */
export async function planFiles(collectionId: number): Promise<PlannedFile[]> {
  const rows = db
    .prepare(
      `SELECT rf.path, rf.system_id AS systemId FROM collection_items ci
       JOIN rom_files rf ON rf.game_id = ci.game_id
       WHERE ci.collection_id = ? ORDER BY rf.path`,
    )
    .all(collectionId) as { path: string; systemId: string }[];

  const files: PlannedFile[] = [];
  const sources = new Set<string>();
  const targets = new Set<string>(); // lower case, as cards ignore it
  const add = async (source: string, systemId: string, systemDir: string) => {
    if (sources.has(source) || !inside(systemDir, source)) return;
    const rel = path.relative(systemDir, source).split(path.sep).join('/');
    const target = `${EMUDECK_FOLDERS[systemId] ?? systemId}/${safePath(rel)}`;
    if (targets.has(target.toLowerCase())) return;
    const stat = await fsp.stat(source).catch(() => null);
    if (!stat?.isFile()) return;
    sources.add(source);
    targets.add(target.toLowerCase());
    files.push({ source, target, size: stat.size, mtime: Math.floor(stat.mtimeMs) });
  };

  const discFolders = new Map<string, { systemId: string; systemDir: string }>();
  for (const row of rows) {
    const source = path.join(config.romsDir, ...row.path.split('/'));
    const systemDir = path.join(config.romsDir, row.path.split('/')[0]);
    await add(source, row.systemId, systemDir);
    const ext = extOf(source);
    if (ext === 'cue' || ext === 'gdi') {
      for (const name of await readList(source)) {
        await add(path.resolve(path.dirname(source), name), row.systemId, systemDir);
      }
    }
    if (systemById(row.systemId)?.extensions.includes('chd')) {
      discFolders.set(path.dirname(source), { systemId: row.systemId, systemDir });
    }
  }
  // playlists that join the discs of a game, when all of those discs are included
  for (const [dir, { systemId, systemDir }] of discFolders) {
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (extOf(name) !== 'm3u') continue;
      const discs = (await readList(path.join(dir, name))).map((d) => path.resolve(dir, d));
      if (discs.length > 0 && discs.every((d) => sources.has(d))) {
        await add(path.join(dir, name), systemId, systemDir);
      }
    }
  }
  return files;
}

const sum = (files: { size: number }[]) => files.reduce((n, f) => n + f.size, 0);

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** Copies under a temporary name, so a half-copied file never looks finished. */
async function copyFile(
  file: PlannedFile,
  target: string,
  onBytes: (n: number) => void,
  signal?: AbortSignal,
) {
  const part = `${target}.romicle-part`;
  try {
    const count = new Transform({
      transform(chunk, _, done) {
        onBytes(chunk.length);
        done(null, chunk);
      },
    });
    await pipeline(
      fs.createReadStream(file.source, { highWaterMark: 1024 * 1024 }),
      count,
      fs.createWriteStream(part),
      { signal },
    );
    await fsp.rename(part, target);
  } catch (err) {
    await fsp.rm(part, { force: true }).catch(() => {});
    throw err;
  }
  // only cosmetic, and some drives refuse
  await fsp.utimes(target, new Date(), new Date(file.mtime)).catch(() => {});
}

// ----------------------------------------------------------- network folder

interface ShareState {
  running: boolean;
  done: number;
  total: number;
  error: string | null;
  /** files left alone because something else with that name was there */
  skipped: number;
  cancelled: boolean;
}

const shareStates = new Map<number, ShareState>();
let shareQueue: Promise<void> = Promise.resolve();
const shareTimers = new Map<number, NodeJS.Timeout>();

export function shareInfo(collection: CollectionRow) {
  if (!collection.folder) return null;
  const state = shareStates.get(collection.id);
  return {
    folder: collection.folder,
    path: path.join(config.collectionsDir, collection.folder),
    /** how to get there from the ROM folder's share; null when it's somewhere else */
    inRoms: inside(config.romsDir, config.collectionsDir)
      ? path.relative(config.romsDir, config.collectionsDir).split(path.sep).join('/')
      : null,
    mode: collection.shared_mode,
    updatedAt: collection.shared_at,
    updating: (state?.running ?? false) || shareTimers.has(collection.id),
    done: state?.done ?? 0,
    total: state?.total ?? 0,
    error: state?.error ?? null,
    skipped: state?.skipped ?? 0,
  };
}

/** A folder name that nothing else is using. */
function freeFolder(name: string): string {
  const base = safeName(name.replace(/\//g, '-')).replace(/^\.+/, '') || 'Collection';
  const used = new Set(
    (db.prepare('SELECT folder FROM collections WHERE folder IS NOT NULL').all() as { folder: string }[])
      .map((r) => r.folder.toLowerCase()),
  );
  for (let n = 1; ; n++) {
    const folder = n === 1 ? base : `${base} ${n}`;
    if (!used.has(folder.toLowerCase()) && !fs.existsSync(path.join(config.collectionsDir, folder))) {
      return folder;
    }
  }
}

/** Removes a file that ROMicle put there, and folders that leaves empty. */
async function removeOurs(root: string, rel: string, size: number) {
  const file = path.join(root, ...rel.split('/'));
  const stat = await fsp.stat(file).catch(() => null);
  // a different size means that someone replaced it
  if (stat?.isFile() && stat.size === size) await fsp.unlink(file);
  for (let dir = path.dirname(file); inside(root, dir); dir = path.dirname(dir)) {
    try {
      await fsp.rmdir(dir); // fails unless it's empty
    } catch {
      break;
    }
  }
}

interface Shared {
  path: string;
  source: string;
  size: number;
  mtime: number;
}

const sharedFiles = (id: number) =>
  db
    .prepare('SELECT path, source, size, mtime FROM collection_files WHERE collection_id = ?')
    .all(id) as unknown as Shared[];

async function updateShare(id: number, state: ShareState) {
  const collection = getCollection(id);
  if (!collection?.folder) return;
  const root = path.join(config.collectionsDir, collection.folder);
  const files = await planFiles(id);
  await fsp.mkdir(root, { recursive: true });

  const wanted = new Map(files.map((f) => [f.target, f]));
  const forget = db.prepare('DELETE FROM collection_files WHERE collection_id = ? AND path = ?');
  const kept = new Set<string>();
  for (const old of sharedFiles(id)) {
    const file = wanted.get(old.path);
    const same = file && file.source === old.source && file.size === old.size && file.mtime === old.mtime;
    const there = await fsp.stat(path.join(root, ...old.path.split('/'))).catch(() => null);
    if (same && there?.size === old.size) {
      kept.add(old.path);
      continue;
    }
    await removeOurs(root, old.path, old.size);
    forget.run(id, old.path);
  }

  const todo = files.filter((f) => !kept.has(f.target));
  state.total = todo.length;
  // links take no space, but only work within one disk or share
  let mode: 'link' | 'copy' = collection.shared_mode ?? 'link';
  const remember = db.prepare(
    'INSERT OR REPLACE INTO collection_files (collection_id, path, source, size, mtime) VALUES (?, ?, ?, ?, ?)',
  );
  let checkedSpace = false;
  for (const file of todo) {
    if (state.cancelled) return;
    const target = path.join(root, ...file.target.split('/'));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    const there = await fsp.stat(target, { bigint: true }).catch(() => null);
    if (there) {
      const source = await fsp.stat(file.source, { bigint: true });
      // ours after all if it's a link to the same file
      if (there.ino !== source.ino || there.dev !== source.dev) {
        state.skipped++;
        state.done++;
        continue;
      }
    } else {
      let linked = false;
      if (mode === 'link') {
        try {
          await fsp.link(file.source, target);
          linked = true;
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code ?? '';
          if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK'].includes(code)) throw err;
          mode = 'copy';
        }
      }
      if (!linked) {
        if (!checkedSpace) {
          const needed = sum(todo.slice(state.done));
          const { free } = await diskInfo('', root);
          if (free !== null && needed + 1e9 > free) {
            throw new Error(
              `Not enough room: the copies need ${gigabytes(needed)} and ${gigabytes(free)} is free`,
            );
          }
          checkedSpace = true;
        }
        await copyFile(file, target, () => {});
      }
    }
    remember.run(id, file.target, file.source, file.size, file.mtime);
    state.done++;
  }
  db.prepare('UPDATE collections SET shared_mode = ?, shared_at = ? WHERE id = ?').run(
    mode,
    new Date().toISOString(),
    id,
  );
}

/** Brings a shared collection's folder up to date, after any update that's running. */
export function syncShare(id: number): Promise<void> {
  clearTimeout(shareTimers.get(id));
  shareTimers.delete(id);
  const state: ShareState = { running: true, done: 0, total: 0, error: null, skipped: 0, cancelled: false };
  shareStates.set(id, state);
  shareQueue = shareQueue.then(async () => {
    try {
      await updateShare(id, state);
    } catch (err) {
      state.error = errorText(err);
      log.warn('Collections', `Couldn't update a shared collection: ${state.error}`);
    } finally {
      state.running = false;
    }
  });
  return shareQueue;
}

/** The same, once changes stop coming in. */
export function syncShareSoon(id: number): void {
  if (!getCollection(id)?.folder) return;
  clearTimeout(shareTimers.get(id));
  shareTimers.set(
    id,
    setTimeout(() => void syncShare(id), 1500),
  );
}

export async function syncAllShares(): Promise<void> {
  const shared = db.prepare('SELECT id FROM collections WHERE folder IS NOT NULL').all() as {
    id: number;
  }[];
  for (const { id } of shared) await syncShare(id);
}

export async function startSharing(collection: CollectionRow): Promise<void> {
  await fsp.mkdir(config.collectionsDir, { recursive: true });
  db.prepare('UPDATE collections SET folder = ?, shared_mode = NULL WHERE id = ?').run(
    freeFolder(collection.name),
    collection.id,
  );
  void syncShare(collection.id);
}

/** Takes the folder away again, except for anything that others put in it. */
export function stopSharing(id: number): Promise<void> {
  clearTimeout(shareTimers.get(id));
  shareTimers.delete(id);
  const state = shareStates.get(id);
  if (state) state.cancelled = true;
  const task = shareQueue.then(async () => {
    const folder = getCollection(id)?.folder;
    if (!folder) return;
    const root = path.join(config.collectionsDir, folder);
    for (const file of sharedFiles(id)) await removeOurs(root, file.path, file.size);
    await fsp.rmdir(root).catch(() => {});
    await fsp.rmdir(config.collectionsDir).catch(() => {});
    db.prepare('DELETE FROM collection_files WHERE collection_id = ?').run(id);
    db.prepare('UPDATE collections SET folder = NULL, shared_mode = NULL, shared_at = NULL WHERE id = ?').run(id);
    shareStates.delete(id);
  });
  shareQueue = task.catch(() => {});
  return task;
}

/** Gives a shared collection's folder its new name. */
export function renameShare(id: number, name: string): Promise<void> {
  const task = shareQueue.then(async () => {
    const folder = getCollection(id)?.folder;
    if (!folder || folder === safeName(name.replace(/\//g, '-'))) return;
    const next = freeFolder(name);
    await fsp.rename(path.join(config.collectionsDir, folder), path.join(config.collectionsDir, next));
    db.prepare('UPDATE collections SET folder = ? WHERE id = ?').run(next, id);
  });
  shareQueue = task.catch(() => {});
  return task;
}

// --------------------------------------------------------------- USB drives

const FAT32 = 0x4d44;
const FAT32_MAX_FILE = 2 ** 32 - 1;

export interface Drive {
  name: string;
  free: number | null;
  total: number | null;
}

/** Drives plugged into the server that have been passed on to ROMicle. */
export async function listDrives(): Promise<{ available: boolean; drives: Drive[] }> {
  let entries: fs.Dirent[];
  let parent: fs.Stats;
  try {
    entries = await fsp.readdir(config.usbDir, { withFileTypes: true });
    parent = await fsp.stat(config.usbDir);
  } catch {
    return { available: false, drives: [] };
  }
  const drives: Drive[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(config.usbDir, entry.name);
    const stat = await fsp.stat(dir).catch(() => null);
    // a folder left behind by an unplugged drive is really the server's memory
    if (!stat || (config.isDocker && stat.dev === parent.dev)) continue;
    const { free, total } = await diskInfo(entry.name, dir);
    drives.push({ name: entry.name, free, total });
  }
  return { available: true, drives: drives.sort((a, b) => a.name.localeCompare(b.name)) };
}

export interface CopyJob {
  collectionId: number;
  collection: string;
  drive: string;
  folder: string;
  status: 'copying' | 'done' | 'failed' | 'cancelled';
  files: number;
  filesDone: number;
  bytes: number;
  bytesDone: number;
  /** already on the drive */
  skipped: number;
  /** left alone: a different file with that name is there */
  conflicts: number;
  current: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

let job: CopyJob | null = null;
let abort: AbortController | null = null;

export const copyJob = () => job;
export const cancelCopy = () => abort?.abort();

/** Starts copying to a drive. Throws when that can't work. */
export async function startCopy(collection: CollectionRow, drive: string, folder: string): Promise<CopyJob> {
  if (job?.status === 'copying') throw new Error(`Still copying ${job.collection} to ${job.drive}`);
  const parts = folder.split(/[/\\]/).map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => /^\.+$/.test(p))) throw new Error('That folder name can’t be used');
  const rel = parts.map(safeName).join('/');
  const controller = new AbortController();
  const mine: CopyJob = {
    collectionId: collection.id,
    collection: collection.name,
    drive,
    folder: rel,
    status: 'copying',
    files: 0,
    filesDone: 0,
    bytes: 0,
    bytesDone: 0,
    skipped: 0,
    conflicts: 0,
    current: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  const before = job;
  job = mine; // claimed before the first wait, so two can't start together
  abort = controller;
  try {
    const found = (await listDrives()).drives.find((d) => d.name === drive);
    if (!found) throw new Error('That drive isn’t connected any more');
    const root = path.join(config.usbDir, drive, rel);
    const todo: PlannedFile[] = [];
    for (const file of await planFiles(collection.id)) {
      const there = await fsp.stat(path.join(root, ...file.target.split('/'))).catch(() => null);
      if (!there) todo.push(file);
      else if (there.size === file.size) mine.skipped++;
      else mine.conflicts++;
    }
    mine.files = todo.length;
    mine.bytes = sum(todo);
    if (found.free !== null && mine.bytes > found.free) {
      throw new Error(
        `Not enough room: this needs ${gigabytes(mine.bytes)} and the drive has ${gigabytes(found.free)} free`,
      );
    }
    const { type } = await fsp.statfs(path.join(config.usbDir, drive));
    const big = type === FAT32 ? todo.find((f) => f.size > FAT32_MAX_FILE) : undefined;
    if (big) {
      throw new Error(
        `${path.basename(big.target)} is over 4 GB, which a FAT32 drive can't hold. Format it as exFAT.`,
      );
    }
    void runCopy(mine, root, todo, controller.signal);
    return mine;
  } catch (err) {
    job = before;
    throw err;
  }
}

async function runCopy(mine: CopyJob, root: string, todo: PlannedFile[], signal: AbortSignal) {
  try {
    for (const file of todo) {
      signal.throwIfAborted();
      mine.current = path.basename(file.target);
      const target = path.join(root, ...file.target.split('/'));
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await copyFile(file, target, (n) => (mine.bytesDone += n), signal);
      mine.filesDone++;
    }
    mine.status = 'done';
    log.info('Collections', `Copied ${mine.collection} to ${mine.drive}: ${mine.filesDone} files`);
  } catch (err) {
    mine.status = signal.aborted ? 'cancelled' : 'failed';
    if (!signal.aborted) {
      mine.error = errorText(err);
      log.error('Collections', `Copying to ${mine.drive} failed: ${mine.error}`);
    }
  } finally {
    mine.current = null;
    mine.finishedAt = new Date().toISOString();
  }
}

// ---------------------------------------------------------------------- ZIP

/**
 * A ZIP made while it's being downloaded. ROMs barely shrink (and most are packed
 * already), so they're stored as they are, which also means the size is known.
 */
export async function zipCollection(
  collectionId: number,
): Promise<{ stream: Readable; size: number; stop: () => void } | null> {
  const files = await planFiles(collectionId);
  if (files.length === 0) return null;
  const zip = new ZipFile();
  const output = zip.outputStream as unknown as Readable;
  let reading: fs.ReadStream | null = null;
  let stopped = false;
  zip.on('error', (err: Error) => output.destroy(err));
  for (const file of files) {
    zip.addReadStreamLazy(
      file.target,
      { compress: false, size: file.size, mtime: new Date(file.mtime), mode: 0o100664 },
      (done) => {
        if (stopped) return;
        reading = fs.createReadStream(file.source, { highWaterMark: 1024 * 1024 });
        reading.on('error', (err) => output.destroy(err));
        done(null, reading);
      },
    );
  }
  const size = await new Promise<number>((resolve) =>
    // (the type definitions leave out the callback's argument)
    zip.end({ forceZip64Format: false, comment: '' }, resolve as () => void),
  );
  const stop = () => {
    stopped = true;
    reading?.destroy();
  };
  return { stream: output, size, stop };
}
