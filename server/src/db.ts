import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { config, ensureDirs } from './config.js';

ensureDirs();

export const db = new DatabaseSync(path.join(config.configDir, 'romicle.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS systems (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    folder TEXT,
    dat_synced_at TEXT
  );

  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    system_id TEXT NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    region TEXT,
    crc32 TEXT,
    size INTEGER,
    serial TEXT,
    monitored INTEGER NOT NULL DEFAULT 0,
    UNIQUE(system_id, name)
  );
  CREATE INDEX IF NOT EXISTS idx_games_system ON games(system_id);
  CREATE INDEX IF NOT EXISTS idx_games_crc ON games(system_id, crc32);

  CREATE TABLE IF NOT EXISTS rom_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    system_id TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    size INTEGER,
    crc32 TEXT,
    game_id INTEGER REFERENCES games(id) ON DELETE SET NULL,
    scanned_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_rom_files_system ON rom_files(system_id);
  CREATE INDEX IF NOT EXISTS idx_rom_files_game ON rom_files(game_id);

  -- fingerprints of known BIOS files, from libretro's System.dat
  CREATE TABLE IF NOT EXISTS bios_known (
    heading TEXT NOT NULL,
    system_id TEXT,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    crc32 TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bios_known_crc ON bios_known(crc32);

  CREATE TABLE IF NOT EXISTS bios_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    -- relative to the ROM folder when inside it, like rom_files
    path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime REAL NOT NULL,
    -- of the BIOS itself, so of what's inside when it's zipped
    crc32 TEXT,
    file_crc32 TEXT,
    -- version text found inside the file (JSON), kept so it's only read once
    text TEXT,
    system_id TEXT,
    heading TEXT,
    status TEXT NOT NULL,
    version TEXT,
    region TEXT,
    released TEXT,
    note TEXT
  );

  -- files that are neither a known game nor a BIOS
  CREATE VIEW IF NOT EXISTS unmatched_files AS
    SELECT * FROM rom_files rf
    WHERE rf.game_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM bios_files b WHERE b.path = rf.path);

  CREATE TABLE IF NOT EXISTS indexers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('newznab', 'torznab')),
    url TEXT NOT NULL,
    api_key TEXT,
    categories TEXT,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS download_clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('sabnzbd', 'qbittorrent')),
    host TEXT NOT NULL,
    api_key TEXT,
    username TEXT,
    password TEXT,
    category TEXT DEFAULT 'romicle',
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER REFERENCES games(id) ON DELETE SET NULL,
    title TEXT,
    protocol TEXT,
    client_id INTEGER,
    external_id TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    progress REAL NOT NULL DEFAULT 0,
    size INTEGER,
    added_at TEXT,
    completed_at TEXT,
    error TEXT
  );

  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER,
    game_name TEXT,
    system_id TEXT,
    event TEXT NOT NULL,
    data TEXT,
    created_at TEXT NOT NULL
  );

  -- release year, developer etc. (JSON), from libretro-database
  CREATE TABLE IF NOT EXISTS game_facts (
    game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    data TEXT NOT NULL
  );

  -- games in the LaunchBox Games Database, and every name each one goes by
  CREATE TABLE IF NOT EXISTS lb_games (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    rating REAL,
    votes INTEGER NOT NULL,
    wiki TEXT,
    facts TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lb_names (
    system_id TEXT NOT NULL,
    key TEXT NOT NULL,
    lb_id INTEGER NOT NULL,
    PRIMARY KEY (system_id, key)
  ) WITHOUT ROWID;

  -- write-ups (JSON), shared by all versions of a game; no data = none exists
  CREATE TABLE IF NOT EXISTS game_articles (
    system_id TEXT NOT NULL,
    title TEXT NOT NULL,
    data TEXT,
    fetched_at INTEGER NOT NULL,
    PRIMARY KEY (system_id, title)
  );

  CREATE TABLE IF NOT EXISTS collections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    card_bytes INTEGER,
    folder TEXT,
    shared_mode TEXT,
    shared_at TEXT
  );
  CREATE TABLE IF NOT EXISTS collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    PRIMARY KEY (collection_id, game_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS idx_collection_items_game ON collection_items(game_id);
  -- what was put in a shared collection's folder, so that only that is ever removed
  CREATE TABLE IF NOT EXISTS collection_files (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    source TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime INTEGER NOT NULL,
    PRIMARY KEY (collection_id, path)
  ) WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

/** Adds columns that older databases don't have yet. */
function addColumns(table: string, columns: Record<string, string>) {
  const existing = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
  );
  for (const [name, type] of Object.entries(columns)) {
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}

// see titles.ts; filled in when a system's game list is downloaded
addColumns('games', { title: 'TEXT', extra: 'INTEGER', english: 'INTEGER', quality: 'INTEGER' });
// see launchbox.ts; score is the rating adjusted for how many people voted
addColumns('games', {
  lb_id: 'INTEGER',
  rating: 'REAL',
  votes: 'INTEGER',
  score: 'REAL',
  year: 'INTEGER',
});
addColumns('systems', { dat_format: 'INTEGER' });
db.exec('CREATE INDEX IF NOT EXISTS idx_games_title ON games(system_id, title)');

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getJsonSetting<T>(key: string, fallback: T): T {
  const raw = getSetting(key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function addHistory(event: string, entry: {
  gameId?: number | null;
  gameName?: string | null;
  systemId?: string | null;
  data?: unknown;
}) {
  db.prepare(
    'INSERT INTO history (game_id, game_name, system_id, event, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    entry.gameId ?? null,
    entry.gameName ?? null,
    entry.systemId ?? null,
    event,
    entry.data != null ? JSON.stringify(entry.data) : null,
    new Date().toISOString(),
  );
}
