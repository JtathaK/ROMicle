import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { db, getJsonSetting } from './db.js';
import { config } from './config.js';
import { ARCHIVE_EXTENSIONS, systemForFolder, systemById, SystemDef } from './systems.js';
import { matchSystem } from './matcher.js';
import { syncDatIfNeeded } from './datSync.js';
import { log } from './log.js';

/** extensions that are never roms, regardless of system */
export const JUNK_EXTENSIONS = new Set([
  'txt', 'nfo', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'xml', 'dat', 'srm', 'sav',
  'state', 'ips', 'bps', 'ups', 'cfg', 'ini', 'log', 'db', 'json', 'html', 'url',
  'm3u', 'lpl', 'bak', 'tmp', 'part',
]);

/** files larger than this are matched by name only (no full-file CRC) */
const CRC_MAX_BYTES = 256 * 1024 * 1024;

const CHUNK = 1024 * 1024;

export async function crc32OfFile(filePath: string): Promise<string | null> {
  let crc = 0;
  const handle = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(CHUNK);
    let pos = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buf, 0, CHUNK, pos);
      if (bytesRead === 0) break;
      crc = zlib.crc32(buf.subarray(0, bytesRead), crc);
      pos += bytesRead;
    }
  } finally {
    await handle.close();
  }
  return (crc >>> 0).toString(16).padStart(8, '0');
}

const EOCD_SIG = 0x06054b50;
const CDFH_SIG = 0x02014b50;

export interface ZipEntry {
  /** of the uncompressed contents, as in the No-Intro DATs */
  crc32: string;
  size: number;
  packedSize: number;
  method: number;
  /** where the entry's own header starts */
  offset: number;
}

/** The largest file in a zip, read from its directory without decompressing anything. */
export async function largestZipEntry(filePath: string): Promise<ZipEntry | null> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const tailLen = Math.min(stat.size, 65557); // max EOCD + comment
    const tail = Buffer.alloc(tailLen);
    await handle.read(tail, 0, tailLen, stat.size - tailLen);

    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;

    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdSize === 0 || cdSize > 64 * 1024 * 1024) return null;

    const cd = Buffer.alloc(cdSize);
    await handle.read(cd, 0, cdSize, cdOffset);

    let best: { crc: number; size: number; at: number } | null = null;
    let p = 0;
    while (p + 46 <= cd.length) {
      if (cd.readUInt32LE(p) !== CDFH_SIG) break;
      const crc = cd.readUInt32LE(p + 16);
      const uncompressed = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      if (best === null || uncompressed > best.size) best = { crc, size: uncompressed, at: p };
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (!best) return null;
    return {
      crc32: (best.crc >>> 0).toString(16).padStart(8, '0'),
      size: best.size,
      packedSize: cd.readUInt32LE(best.at + 20),
      method: cd.readUInt16LE(best.at + 10),
      offset: cd.readUInt32LE(best.at + 42),
    };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

/** Unpacks one zip entry into memory; null if it can't be read. */
export async function readZipEntry(filePath: string, entry: ZipEntry): Promise<Buffer | null> {
  const handle = await fsp.open(filePath, 'r');
  try {
    const header = Buffer.alloc(30);
    await handle.read(header, 0, 30, entry.offset);
    const packed = Buffer.alloc(entry.packedSize);
    const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    await handle.read(packed, 0, packed.length, start);
    if (entry.method === 0) return packed;
    if (entry.method !== 8) return null;
    return zlib.inflateRawSync(packed, { maxOutputLength: Math.max(entry.size, 1) });
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

export function extOf(filename: string): string {
  return path.extname(filename).slice(1).toLowerCase();
}

export async function* walk(dir: string, maxDepth = Infinity): AsyncGenerator<string> {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (maxDepth > 1) yield* walk(full, maxDepth - 1);
    } else if (entry.isFile()) yield full;
  }
}

export interface ScanStatus {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  currentSystem: string | null;
  filesScanned: number;
  error: string | null;
}

export const scanStatus: ScanStatus = {
  running: false,
  startedAt: null,
  finishedAt: null,
  currentSystem: null,
  filesScanned: 0,
  error: null,
};

function isRomFile(def: SystemDef, filename: string): boolean {
  const ext = extOf(filename);
  if (!ext || JUNK_EXTENSIONS.has(ext)) return false;
  if (ARCHIVE_EXTENSIONS.includes(ext)) return true;
  return def.extensions.includes(ext);
}

async function scanSystemFolder(def: SystemDef, folderName: string) {
  const folderPath = path.join(config.romsDir, folderName);
  scanStatus.currentSystem = def.name;

  db.prepare(
    `INSERT INTO systems (id, name, folder) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET folder = excluded.folder, name = excluded.name`,
  ).run(def.id, def.name, folderName);

  const existing = new Map<string, { id: number; size: number; crc32: string | null }>();
  for (const row of db
    .prepare(
      // only this folder's files: several folders can belong to one system
      `SELECT id, path, size, crc32 FROM rom_files
       WHERE system_id = ? AND substr(path, 1, length(?)) = ?`,
    )
    .all(def.id, `${folderName}/`, `${folderName}/`) as { id: number; path: string; size: number; crc32: string | null }[]) {
    existing.set(row.path, row);
  }

  const seen = new Set<string>();
  const now = new Date().toISOString();

  for await (const filePath of walk(folderPath)) {
    const filename = path.basename(filePath);
    if (!isRomFile(def, filename)) continue;
    const relPath = path.relative(config.romsDir, filePath).split(path.sep).join('/');
    seen.add(relPath);
    scanStatus.filesScanned++;

    const stat = await fsp.stat(filePath);
    const prev = existing.get(relPath);
    if (prev && prev.size === stat.size && prev.crc32 !== null) continue; // unchanged

    const ext = extOf(filename);
    let crc: string | null = null;
    if (ext === 'zip') {
      crc = (await largestZipEntry(filePath))?.crc32 ?? null;
    } else if (ext !== '7z' && stat.size <= CRC_MAX_BYTES) {
      crc = await crc32OfFile(filePath);
    }

    db.prepare(
      `INSERT INTO rom_files (system_id, path, filename, size, crc32, scanned_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET size = excluded.size, crc32 = excluded.crc32, scanned_at = excluded.scanned_at`,
    ).run(def.id, relPath, filename, stat.size, crc, now);
  }

  // remove records for files that disappeared
  for (const [relPath, row] of existing) {
    if (!seen.has(relPath)) db.prepare('DELETE FROM rom_files WHERE id = ?').run(row.id);
  }
}

/** Folders in the ROM library that belong to a system. */
export async function libraryFolders(): Promise<{ def: SystemDef; folder: string }[]> {
  const overrides = getJsonSetting<Record<string, string>>('folderOverrides', {});
  const found: { def: SystemDef; folder: string }[] = [];
  for (const entry of await fsp.readdir(config.romsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const overrideId = overrides[entry.name];
    const def = overrideId ? systemById(overrideId) : systemForFolder(entry.name);
    if (def) found.push({ def, folder: entry.name });
  }
  return found;
}

let scanPromise: Promise<void> | null = null;

export function startScan(): Promise<void> {
  if (scanPromise) return scanPromise;
  scanPromise = doScan().finally(() => {
    scanPromise = null;
  });
  return scanPromise;
}

async function doScan() {
  scanStatus.running = true;
  scanStatus.startedAt = new Date().toISOString();
  scanStatus.finishedAt = null;
  scanStatus.filesScanned = 0;
  scanStatus.error = null;

  try {
    if (!fs.existsSync(config.romsDir)) {
      throw new Error(`ROM folder not found: ${config.romsDir}`);
    }
    const found = await libraryFolders();

    // systems whose folder vanished: drop their file records, keep the games/monitored data
    const foundIds = new Set(found.map((f) => f.def.id));
    for (const row of db.prepare('SELECT id FROM systems WHERE folder IS NOT NULL').all() as {
      id: string;
    }[]) {
      if (!foundIds.has(row.id)) {
        db.prepare('UPDATE systems SET folder = NULL WHERE id = ?').run(row.id);
      }
    }
    // files in folders that are gone or now belong to another system
    const systemOf = new Map(found.map((f) => [f.folder, f.def.id]));
    for (const row of db.prepare('SELECT id, system_id, path FROM rom_files').all() as {
      id: number;
      system_id: string;
      path: string;
    }[]) {
      if (systemOf.get(row.path.split('/')[0]) !== row.system_id) {
        db.prepare('DELETE FROM rom_files WHERE id = ?').run(row.id);
      }
    }

    for (const { def, folder } of found) {
      await scanSystemFolder(def, folder);
      await syncDatIfNeeded(def);
      matchSystem(def.id);
    }
    log.info(
      'Library',
      `Scan finished: ${scanStatus.filesScanned} files in ${found.length} system folders`,
    );
  } catch (err) {
    scanStatus.error = err instanceof Error ? err.message : String(err);
  } finally {
    scanStatus.running = false;
    scanStatus.currentSystem = null;
    scanStatus.finishedAt = new Date().toISOString();
  }
}
