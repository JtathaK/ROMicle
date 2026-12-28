import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { config } from './config.js';
import { db, getSetting, setSetting } from './db.js';
import {
  BIOS_DEFS,
  biosDefForHeading,
  biosDefForSystem,
  BiosSlot,
  EXTRA_PS1,
  KNOWN_DETAILS,
  MAME_SET_NOTE,
  VARYING_FILES,
} from './biosDefs.js';
import { BiosText, readBiosText, readPs3Version } from './biosVersion.js';
import { errorText, log } from './log.js';
import {
  crc32OfFile,
  extOf,
  JUNK_EXTENSIONS,
  largestZipEntry,
  libraryFolders,
  readZipEntry,
  walk,
} from './scanner.js';
import { SYSTEM_DEFS, systemById } from './systems.js';

const LIST_REFRESH_MS = 7 * 24 * 60 * 60 * 1000; // weekly
/** larger files are only fingerprinted when their size is on the list */
const READ_MAX_BYTES = 16 * 1024 * 1024;
/** parts that emulators keep next to a PS2 BIOS */
const COMPANION_EXTENSIONS = new Set(['rom1', 'rom2', 'erom', 'nvm', 'mec', 'mch']);
/** in System.dat, but emulator data, cheat carts or games rather than a BIOS */
const NOT_BIOS = /^(sk|sk2chip|areplay|ggenie)\.bin$|^gamegenie\.nes$|\.(yaml|db|zim|pk3|dat|sf2|m4b|tbl|cpt|lab|xml|pal)$|codehandler\.bin$|^(dinothawr|scumm|gui-icons)/i;

export type BiosStatus =
  /** identical to a known good copy */
  | 'verified'
  /** its version could be read, but this exact copy isn't on the list */
  | 'unlisted'
  /** named like a BIOS that can't be checked */
  | 'unchecked'
  /** named like a known BIOS, but the contents are different */
  | 'mismatch'
  | 'unknown';

interface KnownRow {
  heading: string;
  system_id: string | null;
  name: string;
  size: number;
  crc32: string;
}

interface BiosFileRow {
  id: number;
  path: string;
  filename: string;
  size: number;
  mtime: number;
  /** of the BIOS itself, so of what's inside when it's zipped */
  crc32: string | null;
  file_crc32: string | null;
  text: string | null;
  system_id: string | null;
  heading: string | null;
  status: BiosStatus;
  version: string | null;
  region: string | null;
  released: string | null;
  note: string | null;
}

// ------------------------------------------------------- list of known files

/** libretro's System.dat: sections of "rom ( … )" lines, each under a comment. */
export function parseSystemDat(text: string): KnownRow[] {
  const rows: KnownRow[] = [];
  let heading = '';
  for (const line of text.split('\n')) {
    const comment = line.match(/^\s*comment "(.*)"/);
    if (comment) {
      heading = comment[1];
      continue;
    }
    const rom = line.match(/^\s*rom \( name (?:"([^"]+)"|(\S+)) size (\d+) crc ([0-9A-Fa-f]{8})\b/);
    if (!rom) continue;
    const name = (rom[1] ?? rom[2]).split('/').pop()!;
    if (NOT_BIOS.test(name)) continue;
    rows.push({
      heading,
      system_id: biosDefForHeading(heading)?.systemId ?? null,
      name,
      size: Number(rom[3]),
      crc32: rom[4].toLowerCase(),
    });
  }
  return rows;
}

export async function syncBiosList(): Promise<void> {
  const res = await fetch(`${config.libretroDbBase}/dat/System.dat`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`The list of known BIOS files returned HTTP ${res.status}`);
  const rows = parseSystemDat(await res.text());
  if (rows.length === 0) throw new Error('The list of known BIOS files was empty');
  for (const [name, crc32] of EXTRA_PS1) {
    if (rows.some((r) => r.crc32 === crc32 && r.name === name)) continue;
    rows.push({ heading: 'Sony - PlayStation', system_id: 'psx', name, size: 524288, crc32 });
  }

  const insert = db.prepare(
    'INSERT INTO bios_known (heading, system_id, name, size, crc32) VALUES (?, ?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM bios_known');
    for (const r of rows) insert.run(r.heading, r.system_id, r.name, r.size, r.crc32);
    setSetting('biosListSyncedAt', new Date().toISOString());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  log.info('BIOS', `List of known files updated: ${rows.length} files`);
}

let listError: string | null = null;

/** Refreshes the list weekly; an old copy is fine if that fails. */
async function syncListIfNeeded() {
  const last = getSetting('biosListSyncedAt');
  if (last && Date.now() - new Date(last).getTime() < LIST_REFRESH_MS) return;
  try {
    await syncBiosList();
    listError = null;
  } catch (err) {
    listError = errorText(err);
    log.warn('BIOS', `Couldn't download the list of known files: ${listError}`);
  }
}

const loadKnown = () =>
  db.prepare('SELECT heading, system_id, name, size, crc32 FROM bios_known').all() as unknown as KnownRow[];

// ---------------------------------------------------------------- scanning

/** The BIOS folder: from settings, else "bios" in the ROM folder. */
export function biosDir(): string {
  const custom = getSetting('biosDir');
  if (custom) return path.resolve(custom);
  try {
    const found = fs
      .readdirSync(config.romsDir, { withFileTypes: true })
      .find((e) => e.isDirectory() && e.name.toLowerCase() === 'bios');
    if (found) return path.join(config.romsDir, found.name);
  } catch {
    /* no ROM folder */
  }
  return path.join(config.romsDir, 'bios');
}

/** Same form as rom_files.path for files in the ROM folder; otherwise absolute. */
function storedPath(file: string): string {
  const rel = path.relative(config.romsDir, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return file;
  return rel.split(path.sep).join('/');
}

interface Contents {
  crc32: string | null;
  text: BiosText | null;
}

async function readContents(file: string, size: number, knownSizes: Set<number>): Promise<Contents> {
  const name = path.basename(file).toLowerCase();
  if (name.endsWith('.pup')) {
    return {
      crc32: knownSizes.has(size) ? await crc32OfFile(file) : null,
      text: await readPs3Version(file),
    };
  }
  if (size > READ_MAX_BYTES) {
    return { crc32: knownSizes.has(size) ? await crc32OfFile(file) : null, text: null };
  }
  const buf = await fsp.readFile(file);
  return { crc32: zlib.crc32(buf).toString(16).padStart(8, '0'), text: readBiosText(buf) };
}

type Identity = Pick<
  BiosFileRow,
  'system_id' | 'heading' | 'status' | 'version' | 'region' | 'released' | 'note'
>;

function details(names: string[]) {
  const all = names.map((n) => KNOWN_DETAILS[n.toLowerCase()]).filter(Boolean);
  return {
    version: all.find((d) => d.version)?.version ?? null,
    region: all.find((d) => d.region)?.region ?? null,
  };
}

/** Decides what a file is, from its fingerprint first and its name last. */
function identify(
  known: KnownRow[],
  filename: string,
  size: number,
  { crc32, text }: Contents,
  folderSystem: string | null,
): Identity {
  const same = known.filter((k) => k.crc32 === crc32 && k.size === size);
  if (same.length > 0) {
    const match = same.find((k) => k.system_id === folderSystem) ?? same[0];
    const extra = details(same.map((k) => k.name));
    return {
      system_id: match.system_id,
      heading: match.heading,
      status: 'verified',
      version: text?.version ?? extra.version,
      region: text?.region ?? extra.region,
      released: text?.released ?? null,
      note: null,
    };
  }

  if (text) {
    return {
      system_id: text.systemId,
      heading: null,
      status: 'unlisted',
      version: text.version,
      region: text.region,
      released: text.released,
      note:
        text.systemId === 'ps3'
          ? null
          : "This exact copy isn't on the list of known files. It could be a less common version, or a modified or damaged copy",
    };
  }

  const lower = filename.toLowerCase();
  const named = known.filter(
    (k) =>
      k.name.toLowerCase() === lower && (folderSystem === null || k.system_id === folderSystem),
  );
  if (named.length > 0) {
    const varies = VARYING_FILES[lower] ?? (lower.endsWith('.zip') ? MAME_SET_NOTE : null);
    const sizes = [...new Set(named.map((k) => k.size))];
    return {
      system_id: named[0].system_id,
      heading: named[0].heading,
      status: varies ? 'unchecked' : 'mismatch',
      version: null,
      region: null,
      released: null,
      note:
        varies ??
        (sizes.includes(size)
          ? 'The name is right, but the contents differ from the known good copy. It may be damaged or modified'
          : `The name is right, but the size is wrong: it should be ${sizes
              .map((s) => `${s.toLocaleString('en')} bytes`)
              .join(' or ')}`),
    };
  }

  return {
    system_id: null, heading: null, status: 'unknown', version: null, region: null, released: null,
    note: null,
  };
}

/** Files that could be a BIOS: everything in the BIOS folder, and likely ones next to the games. */
async function findCandidates(known: KnownRow[]): Promise<Map<string, string | null>> {
  /** path -> system whose folder it's in, or null for the BIOS folder */
  const files = new Map<string, string | null>();

  const dir = biosDir();
  if (fs.existsSync(dir)) {
    for await (const file of walk(dir)) {
      const name = path.basename(file);
      const ext = extOf(name);
      if (name.startsWith('.') || JUNK_EXTENSIONS.has(ext) || COMPANION_EXTENSIONS.has(ext)) continue;
      files.set(file, null);
    }
  }

  for (const { def, folder } of await libraryFolders()) {
    const names = new Set(
      known.filter((k) => k.system_id === def.id).map((k) => k.name.toLowerCase()),
    );
    if (names.size === 0) continue;
    // BIOS files sit at the top or one folder down; don't crawl every game
    for await (const file of walk(path.join(config.romsDir, folder), 2)) {
      if (names.has(path.basename(file).toLowerCase()) && !files.has(file)) files.set(file, def.id);
    }
  }

  // already fingerprinted by the library scan: known copies under any name,
  // and PlayStation files of exactly a BIOS's size
  const rows = db
    .prepare(
      `SELECT rf.path, rf.system_id FROM rom_files rf
       WHERE rf.crc32 IN (SELECT crc32 FROM bios_known)
          OR (rf.game_id IS NULL AND rf.system_id IN ('psx', 'ps2')
              AND rf.size IN (524288, 1048576, 4194304))`,
    )
    .all() as { path: string; system_id: string }[];
  for (const row of rows) {
    const file = path.join(config.romsDir, ...row.path.split('/'));
    if (!files.has(file)) files.set(file, row.system_id);
  }
  return files;
}

export async function scanBios(): Promise<void> {
  await syncListIfNeeded();
  const known = loadKnown();
  const knownSizes = new Set(known.map((k) => k.size));
  const previous = new Map(
    (db.prepare('SELECT * FROM bios_files').all() as unknown as BiosFileRow[]).map((r) => [r.path, r]),
  );

  const found: Omit<BiosFileRow, 'id'>[] = [];
  let unreadable = 0;
  for (const [file, folderSystem] of await findCandidates(known)) {
    const stored = storedPath(file);
    const filename = path.basename(file);
    try {
      const stat = await fsp.stat(file);
      const prev = previous.get(stored);
      let contents: Contents;
      if (prev && prev.size === stat.size && prev.mtime === stat.mtimeMs && prev.file_crc32) {
        contents = { crc32: prev.file_crc32, text: prev.text ? JSON.parse(prev.text) : null };
      } else {
        contents = await readContents(file, stat.size, knownSizes);
      }
      let who = identify(known, filename, stat.size, contents, folderSystem);
      let crc32 = contents.crc32;

      // a zipped BIOS: look at the file inside
      if (extOf(filename) === 'zip' && who.status === 'unknown') {
        const entry = await largestZipEntry(file);
        const inner = entry && entry.size <= READ_MAX_BYTES ? await readZipEntry(file, entry) : null;
        if (entry && inner) {
          who = identify(
            known, filename.replace(/\.zip$/i, ''), entry.size,
            { crc32: entry.crc32, text: readBiosText(inner) }, folderSystem,
          );
          if (who.status !== 'unknown') {
            crc32 = entry.crc32;
            who.note = [who.note, 'Zipped: most emulators need it unzipped first'].filter(Boolean).join('. ');
          }
        }
      }

      // next to the games, anything unrecognised is just an unmatched ROM
      if (who.status === 'unknown' && folderSystem !== null) continue;
      found.push({
        path: stored,
        filename,
        size: stat.size,
        mtime: stat.mtimeMs,
        crc32,
        file_crc32: contents.crc32,
        text: contents.text ? JSON.stringify(contents.text) : null,
        ...who,
      });
    } catch (err) {
      unreadable++;
      log.warn('BIOS', `Couldn't read ${stored}: ${errorText(err)}`);
    }
  }

  const insert = db.prepare(
    `INSERT INTO bios_files (path, filename, size, mtime, crc32, file_crc32, text, system_id, heading,
       status, version, region, released, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM bios_files');
    for (const f of found) {
      insert.run(
        f.path, f.filename, f.size, f.mtime, f.crc32, f.file_crc32, f.text, f.system_id, f.heading,
        f.status, f.version, f.region, f.released, f.note,
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const good = found.filter((f) => f.status === 'verified').length;
  log.info('BIOS', `Check finished: ${found.length} files, ${good} match a known good copy`);
  if (unreadable) throw new Error(`${unreadable} ${unreadable === 1 ? 'file' : 'files'} couldn't be read`);
}

// ---------------------------------------------------------------- overview

/** "scph5501.bin" -> "SCPH-5501" */
function consoleModel(name: string): string | null {
  const m = name.match(/^scph[-_]?(\d{3,5}\w?)\.bin$/i);
  return m && `SCPH-${m[1]}`;
}

export function biosOverview() {
  const dir = biosDir();
  const known = loadKnown();
  const byCrc = new Map<string, KnownRow[]>();
  const byName = new Map<string, KnownRow>();
  for (const k of known) {
    byCrc.set(k.crc32, [...(byCrc.get(k.crc32) ?? []), k]);
    // the list's own entry wins over extra versions of the same console
    const key = `${k.system_id}|${k.name.toLowerCase()}`;
    if (!byName.has(key)) byName.set(key, k);
  }
  const rows = db
    .prepare('SELECT * FROM bios_files ORDER BY filename COLLATE NOCASE')
    .all() as unknown as BiosFileRow[];

  const files = rows.map((r) => {
    const names =
      r.status === 'verified'
        ? [...new Set((byCrc.get(r.crc32 ?? '') ?? [])
            .filter((k) => k.system_id === r.system_id)
            .map((k) => k.name))]
        : [];
    return {
      id: r.id,
      path: r.path,
      filename: r.filename,
      size: r.size,
      crc32: r.crc32,
      systemId: r.system_id,
      heading: r.heading,
      status: r.status,
      version: r.version,
      region: r.region,
      released: r.released,
      note: r.note,
      besideGames: path.relative(dir, path.resolve(config.romsDir, r.path)).startsWith('..'),
      models: names.map(consoleModel).filter((m) => m !== null),
      // emulators often look for one exact name (but not for PS2)
      usualNames:
        r.system_id !== 'ps2' && !names.some((n) => n.toLowerCase() === r.filename.toLowerCase())
          ? names.filter((n) => !/^scph.*\(/i.test(n)) // "scph9002(7502).bin"
          : [],
    };
  });
  type File = (typeof files)[number];

  const fills = (systemId: string, slot: BiosSlot, file: File) => {
    if (file.systemId !== systemId || file.status === 'mismatch') return false;
    if (slot.region && file.region === slot.region) return true;
    const accepted = [slot.file, ...(slot.alt ?? [])].map((n) => n.toLowerCase());
    if (file.status === 'verified') {
      return accepted.some((n) => byName.get(`${systemId}|${n}`)?.crc32 === file.crc32);
    }
    // e.g. a newer PS3 update, or a file that can't be checked
    return !slot.region && accepted.includes(file.filename.toLowerCase());
  };

  const inLibrary = new Set(
    (db.prepare('SELECT id FROM systems WHERE folder IS NOT NULL').all() as { id: string }[]).map(
      (r) => r.id,
    ),
  );
  const systems = BIOS_DEFS.map((def) => ({
    id: def.systemId,
    name: systemById(def.systemId)?.name ?? def.systemId,
    inLibrary: inLibrary.has(def.systemId),
    need: def.need,
    perRegion: def.perRegion ?? false,
    about: def.about,
    slots: def.slots.map((slot) => ({
      label: slot.label,
      file: slot.file,
      optional: slot.optional ?? false,
      filled: files.some((f) => fills(def.systemId, slot, f)),
    })),
    files: files.filter((f) => f.systemId === def.systemId),
  })).sort(
    (a, b) => b.need.localeCompare(a.need) || a.name.localeCompare(b.name), // required first
  );

  return {
    folder: dir,
    folderExists: fs.existsSync(dir),
    listSyncedAt: getSetting('biosListSyncedAt'),
    listError: known.length === 0 ? listError : null,
    systems,
    /** known files for systems ROMicle doesn't cover */
    other: files.filter((f) => f.systemId === null && f.status !== 'unknown'),
    unknown: files.filter((f) => f.status === 'unknown'),
    noBiosNeeded: SYSTEM_DEFS.filter((d) => !biosDefForSystem(d.id)).map((d) => ({
      name: d.name,
      inLibrary: inLibrary.has(d.id),
    })),
  };
}
