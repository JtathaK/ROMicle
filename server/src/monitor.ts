import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { db, getSetting } from './db.js';
import { config } from './config.js';
import { scanStatus } from './scanner.js';
import { listIndexers } from './indexers.js';
import { ClientRow, listClients, testClient } from './downloadClients.js';
import { errorText } from './log.js';

const pkg = JSON.parse(
  fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };
export const version = pkg.version;

const startedAt = new Date(Date.now() - process.uptime() * 1000);

export const downloadsDir = () => getSetting('downloadsDir') ?? '/downloads';

// ----------------------------------------------------------- cpu & memory

export interface ResourceSample {
  time: number;
  /** % of the whole machine's CPU, 0–100 */
  cpu: number;
  appCpu: number;
  /** bytes */
  memory: number;
  appMemory: number;
}

const SAMPLE_MS = 5000;
const MAX_SAMPLES = 60; // five minutes
const samples: ResourceSample[] = [];

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

let lastCpu = cpuTimes();
let lastApp = process.cpuUsage();
let lastAt = process.hrtime.bigint();

const percent = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;

function takeSample() {
  const cpu = cpuTimes();
  const app = process.cpuUsage();
  const at = process.hrtime.bigint();
  const total = cpu.total - lastCpu.total;
  const elapsedUs = Number(at - lastAt) / 1000;
  const appUs = app.user + app.system - lastApp.user - lastApp.system;
  samples.push({
    time: Date.now(),
    cpu: total > 0 ? percent((1 - (cpu.idle - lastCpu.idle) / total) * 100) : 0,
    appCpu: elapsedUs > 0 ? percent((appUs / elapsedUs / os.cpus().length) * 100) : 0,
    memory: os.totalmem() - os.freemem(),
    appMemory: process.memoryUsage.rss(),
  });
  if (samples.length > MAX_SAMPLES) samples.shift();
  lastCpu = cpu;
  lastApp = app;
  lastAt = at;
}

export function startMonitor() {
  setTimeout(takeSample, 500).unref();
  setInterval(takeSample, SAMPLE_MS).unref();
}

export function resources() {
  return {
    cores: os.cpus().length,
    cpuModel: os.cpus()[0]?.model.trim() ?? null,
    totalMemory: os.totalmem(),
    intervalMs: SAMPLE_MS,
    samples,
  };
}

// ------------------------------------------------------------------ disks

export interface DiskInfo {
  label: string;
  path: string;
  /** null when the folder is missing or the disk didn't answer */
  free: number | null;
  total: number | null;
}

export async function diskInfo(label: string, dir: string): Promise<DiskInfo> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const stat = await Promise.race([
      fsp.statfs(dir),
      // a dead network mount can hang forever
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), 4000);
      }),
    ]);
    return { label, path: dir, free: stat.bavail * stat.bsize, total: stat.blocks * stat.bsize };
  } catch {
    return { label, path: dir, free: null, total: null };
  } finally {
    clearTimeout(timer);
  }
}

export function disks(): Promise<DiskInfo[]> {
  return Promise.all([
    diskInfo('ROMs', config.romsDir),
    diskInfo('Downloads', downloadsDir()),
    diskInfo('Config', config.configDir),
  ]);
}

// ------------------------------------------------------------------ about

function databaseSize(): number {
  let size = 0;
  for (const suffix of ['', '-wal']) {
    try {
      size += fs.statSync(path.join(config.configDir, `romicle.db${suffix}`)).size;
    } catch {
      /* no such file */
    }
  }
  return size;
}

export function about() {
  const library = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM systems WHERE folder IS NOT NULL) AS systems,
         (SELECT COUNT(DISTINCT game_id) FROM rom_files) AS games,
         (SELECT COUNT(*) FROM rom_files) AS files,
         (SELECT COUNT(*) FROM unmatched_files) AS unmatched,
         (SELECT COALESCE(SUM(size), 0) FROM rom_files) AS size`,
    )
    .get() as Record<'systems' | 'games' | 'files' | 'unmatched' | 'size', number>;
  const { sqlite } = db.prepare('SELECT sqlite_version() AS sqlite').get() as { sqlite: string };

  return {
    version,
    commit: process.env.ROMICLE_COMMIT || null,
    docker: config.isDocker,
    node: process.versions.node,
    sqlite,
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    hostname: os.hostname(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    port: config.port,
    startedAt: startedAt.toISOString(),
    uptime: process.uptime(),
    hostUptime: os.uptime(),
    configDir: config.configDir,
    romsDir: config.romsDir,
    downloadsDir: downloadsDir(),
    databaseSize: databaseSize(),
    library,
  };
}

// ----------------------------------------------------------------- health

export interface HealthIssue {
  level: 'warning' | 'error';
  message: string;
  /** page in the app where it can be fixed */
  link?: string;
}

const GB = 1024 ** 3;
const CLIENT_CHECK_MS = 60_000;
const clientChecks = new Map<string, { at: number; result: Promise<string | null> }>();

/** Error text if a download client can't be reached; remembered for a minute. */
function clientProblem(client: ClientRow): Promise<string | null> {
  const key = JSON.stringify(client);
  const known = clientChecks.get(key);
  if (known && Date.now() - known.at < CLIENT_CHECK_MS) return known.result;
  const result = testClient(client).then(
    () => null,
    (err) => errorText(err),
  );
  for (const [k, check] of clientChecks) {
    if (Date.now() - check.at >= CLIENT_CHECK_MS) clientChecks.delete(k);
  }
  clientChecks.set(key, { at: Date.now(), result });
  return result;
}

async function canAccess(dir: string, mode: number): Promise<boolean> {
  return fsp.access(dir, mode).then(
    () => true,
    () => false,
  );
}

export async function health(): Promise<HealthIssue[]> {
  const issues: HealthIssue[] = [];
  const media = '/settings/media';

  if (!(await canAccess(config.romsDir, fs.constants.R_OK))) {
    issues.push({
      level: 'error',
      message: `ROM folder is missing or can't be read: ${config.romsDir}`,
      link: media,
    });
  } else if (!(await canAccess(config.romsDir, fs.constants.W_OK))) {
    issues.push({
      level: 'warning',
      message: `ROM folder is read-only, so downloads can't be imported: ${config.romsDir}`,
      link: media,
    });
  }

  if (scanStatus.error) {
    issues.push({ level: 'error', message: `Last library scan failed: ${scanStatus.error}`, link: '/system/logs' });
  }

  const indexers = listIndexers().filter((i) => i.enabled);
  const clients = listClients().filter((c) => c.enabled);
  if (indexers.length === 0) {
    issues.push({
      level: 'warning',
      message: "No indexers are enabled, so ROMicle can't search for games",
      link: '/settings/indexers',
    });
  }
  if (clients.length === 0) {
    issues.push({
      level: 'warning',
      message: "No download clients are enabled, so ROMicle can't download games",
      link: '/settings/clients',
    });
  } else {
    if (!(await canAccess(downloadsDir(), fs.constants.R_OK))) {
      issues.push({
        level: 'error',
        message: `Downloads folder is missing or can't be read: ${downloadsDir()}`,
        link: media,
      });
    }
    for (const [indexerType, clientType, name] of [
      ['newznab', 'sabnzbd', 'SABnzbd'],
      ['torznab', 'qbittorrent', 'qBittorrent'],
    ]) {
      if (
        indexers.some((i) => i.type === indexerType) &&
        !clients.some((c) => c.type === clientType)
      ) {
        issues.push({
          level: 'warning',
          message: `A ${indexerType} indexer is enabled but ${name} isn't set up to download its results`,
          link: '/settings/clients',
        });
      }
    }
    const problems = await Promise.all(clients.map(clientProblem));
    problems.forEach((problem, i) => {
      if (problem) {
        issues.push({
          level: 'error',
          message: `Can't connect to ${clients[i].name}: ${problem}`,
          link: '/settings/clients',
        });
      }
    });
  }

  const noList = db
    .prepare(
      `SELECT name FROM systems s WHERE folder IS NOT NULL
         AND NOT EXISTS(SELECT 1 FROM games g WHERE g.system_id = s.id) ORDER BY name`,
    )
    .all() as { name: string }[];
  if (noList.length > 0 && !scanStatus.running) {
    issues.push({
      level: 'warning',
      message: `No game list could be downloaded for: ${noList.map((s) => s.name).join(', ')}`,
      link: '/system/tasks',
    });
  }

  for (const disk of await disks()) {
    const minimum = disk.label === 'Config' ? GB : 5 * GB;
    if (disk.free !== null && disk.free < minimum) {
      issues.push({
        level: 'warning',
        message: `${disk.label} disk is nearly full: ${(disk.free / GB).toFixed(1)} GB free`,
      });
    }
  }

  return issues.sort((a, b) => a.level.localeCompare(b.level)); // errors first
}
