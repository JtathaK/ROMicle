export interface System {
  id: string;
  name: string;
  folder: string | null;
  datSyncedAt: string | null;
  total: number;
  have: number;
  unmatched: number;
  wanted: number;
}

export interface Game {
  id: number;
  /** full database name, e.g. "Tetris (Europe) (Rev 1)" */
  name: string;
  /** name to show: without region and version when there's only one entry */
  label: string;
  region: string | null;
  monitored: number;
  have: number;
  /** first known release */
  year: number | null;
  /** out of 5, by LaunchBox players */
  rating: number | null;
  votes: number | null;
}

export type GameSort = 'name' | 'rating' | 'popular' | 'oldest' | 'newest' | 'added';

/** everything known about one game */
export interface GameDetails extends Game {
  systemId: string;
  systemName: string;
  ratingUrl: string | null;
  facts: {
    year?: number;
    month?: number;
    developer?: string;
    publisher?: string;
    genre?: string;
    series?: string;
    players?: number;
    rating?: string;
  };
  /** where any version of it came out */
  regions: string[];
  files: { path: string; filename: string; size: number | null }[];
  /** ids of the collections it's in */
  collections: number[];
  downloads: Pick<QueueItem, 'id' | 'title' | 'status' | 'progress' | 'error'>[];
  searchQuery: string;
}

export interface Article {
  title: string | null;
  text: string;
  url: string | null;
  source: string;
  /** out of 100 */
  critics: { site: string; score: number }[];
  facts: { firstReleased?: number; developer?: string; publisher?: string; genre?: string };
}

export type GameFilter = 'all' | 'have' | 'missing' | 'wanted';

export interface GamesResponse {
  total: number;
  limit: number;
  offset: number;
  records: Game[];
  /**
   * what the list can be jumped through, in list order: games per A–Z bucket
   * ("#" = not a letter), or per year ("?" = unknown); empty for other orders
   */
  letters: { letter: string; count: number }[];
  /** otherRegions: games you own that never came out in the region, left out of "have" */
  counts: Record<GameFilter | 'otherRegions', number>;
}

export interface WantedGame {
  id: number;
  name: string;
  region: string | null;
  systemId: string;
  systemName: string;
}

export interface SearchResult {
  indexerId: number;
  indexer: string;
  protocol: 'usenet' | 'torrent';
  title: string;
  size: number | null;
  publishDate: string | null;
  ageDays: number | null;
  seeders: number | null;
  leechers: number | null;
  downloadUrl: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  errors: string[];
}

export interface QueueItem {
  id: number;
  game_id: number | null;
  gameName: string | null;
  systemId: string | null;
  title: string;
  protocol: string;
  status: string;
  progress: number;
  size: number | null;
  added_at: string;
  error: string | null;
}

export interface HistoryItem {
  id: number;
  game_id: number | null;
  game_name: string | null;
  system_id: string | null;
  event: string;
  data: string | null;
  created_at: string;
}

export interface Indexer {
  id: number;
  name: string;
  type: 'newznab' | 'torznab';
  url: string;
  api_key: string | null;
  categories: string | null;
  enabled: number;
}

export interface DownloadClient {
  id: number;
  name: string;
  type: 'sabnzbd' | 'qbittorrent';
  host: string;
  api_key: string | null;
  username: string | null;
  password: string | null;
  category: string | null;
  enabled: number;
}

export interface Settings {
  romsDir: string;
  downloadsDir: string;
  /** empty = "bios" in the ROM folder */
  biosDir: string;
  defaultRegion: string;
  /** hide other versions, demos, homebrew and re-releases */
  oneEntryPerGame: boolean;
  renameImports: boolean;
  /** 0 = only at startup */
  scanIntervalHours: number;
  folderOverrides: Record<string, string>;
  remotePathMappings: { remote: string; local: string }[];
}

export interface AppStatus {
  app: string;
  version: string;
  romsDir: string;
  romsDirExists: boolean;
  scan: {
    running: boolean;
    startedAt: string | null;
    finishedAt: string | null;
    currentSystem: string | null;
    filesScanned: number;
    error: string | null;
  };
}

export interface SystemStatus {
  about: {
    version: string;
    commit: string | null;
    docker: boolean;
    node: string;
    sqlite: string;
    os: string;
    hostname: string;
    timezone: string;
    port: number;
    startedAt: string;
    /** seconds */
    uptime: number;
    hostUptime: number;
    configDir: string;
    databaseSize: number;
    library: Record<'systems' | 'games' | 'files' | 'unmatched' | 'size', number>;
  };
  disks: { label: string; path: string; free: number | null; total: number | null }[];
}

export interface Resources {
  cores: number;
  cpuModel: string | null;
  totalMemory: number;
  intervalMs: number;
  samples: { time: number; cpu: number; appCpu: number; memory: number; appMemory: number }[];
}

export interface HealthIssue {
  level: 'warning' | 'error';
  message: string;
  link?: string;
}

export interface TaskInfo {
  id: string;
  name: string;
  description: string;
  intervalMs: number;
  /** when it runs, if not on a timer */
  trigger: string | null;
  running: boolean;
  lastRun: string | null;
  durationMs: number | null;
  nextRun: string | null;
  error: string | null;
}

export interface BiosFile {
  id: number;
  path: string;
  filename: string;
  size: number;
  crc32: string | null;
  systemId: string | null;
  heading: string | null;
  status: 'verified' | 'unlisted' | 'unchecked' | 'mismatch' | 'unknown';
  version: string | null;
  region: string | null;
  released: string | null;
  note: string | null;
  /** in a game folder rather than the BIOS folder */
  besideGames: boolean;
  /** consoles that shipped with it */
  models: string[];
  /** names emulators expect, when the file is called something else */
  usualNames: string[];
}

export interface BiosSystem {
  id: string;
  name: string;
  inLibrary: boolean;
  need: 'required' | 'optional';
  about: string;
  perRegion: boolean;
  slots: { label: string; file: string; optional: boolean; filled: boolean }[];
  files: BiosFile[];
}

export interface BiosOverview {
  folder: string;
  folderExists: boolean;
  listSyncedAt: string | null;
  listError: string | null;
  checking: boolean;
  systems: BiosSystem[];
  other: BiosFile[];
  unknown: BiosFile[];
  noBiosNeeded: { name: string; inLibrary: boolean }[];
}

/** Games picked to take along, up to the size of a memory card. */
export interface Collection {
  id: number;
  name: string;
  /** null = no limit */
  cardBytes: number | null;
  /** what fits after formatting */
  usableBytes: number | null;
  bytes: number;
  games: number;
  systems: { id: string; name: string; games: number; bytes: number }[];
  /** games to show covers of */
  covers: number[];
  share: {
    folder: string;
    path: string;
    /** the folder it's in, within the ROM share; null when it's elsewhere */
    inRoms: string | null;
    mode: 'link' | 'copy' | null;
    updatedAt: string | null;
    updating: boolean;
    done: number;
    total: number;
    error: string | null;
    skipped: number;
  } | null;
}

export interface CollectionGame {
  id: number;
  name: string;
  label: string;
  systemId: string;
  systemName: string;
  year: number | null;
  rating: number | null;
  votes: number | null;
  size: number | null;
  files: number;
}

export interface CollectionContents {
  collection: Collection;
  gameIds: number[];
}

export interface AddResult {
  added: number;
  tooBig: number;
  notOwned: number;
}

export type SuggestionKind = 'popular' | 'rated' | 'mix' | 'gems';

export interface Suggestions {
  games: {
    /** one for each disc */
    ids: number[];
    label: string;
    systemId: string;
    systemName: string;
    size: number;
    year: number | null;
    votes: number;
    rating: number | null;
    gem: boolean;
  }[];
  bytes: number;
  ranOut: boolean;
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
  skipped: number;
  conflicts: number;
  current: string | null;
  error: string | null;
}

export interface Drives {
  /** false = ROMicle hasn't been given access to USB drives */
  available: boolean;
  drives: { name: string; free: number | null; total: number | null }[];
  job: CopyJob | null;
}

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  time: string;
  level: LogLevel;
  source: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    // the server rejects an empty body that claims to be JSON
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      /* not json */
    }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

export const api = {
  status: () => request<AppStatus>('/api/status'),
  scan: () => request<{ started: boolean }>('/api/scan', { method: 'POST' }),
  systems: () => request<System[]>('/api/systems'),
  systemDefs: () => request<{ id: string; name: string; added: boolean }[]>('/api/systems/defs'),
  addSystem: (systemId: string) =>
    request<{ id: string; folder: string }>('/api/systems', {
      method: 'POST',
      body: JSON.stringify({ systemId }),
    }),
  refreshDat: (id: string) =>
    request<{ games: number }>(`/api/systems/${id}/refresh-dat`, { method: 'POST' }),
  games: (
    systemId: string,
    opts: {
      filter?: GameFilter;
      search?: string;
      region?: string;
      limit?: number;
      offset?: number;
      /** start at this A–Z bucket or year instead of at an offset */
      letter?: string;
      sort?: GameSort;
    },
  ) => {
    const params = new URLSearchParams();
    if (opts.filter) params.set('filter', opts.filter);
    if (opts.search) params.set('search', opts.search);
    if (opts.region) params.set('region', opts.region);
    if (opts.limit != null) params.set('limit', String(opts.limit));
    if (opts.offset != null) params.set('offset', String(opts.offset));
    if (opts.letter) params.set('letter', opts.letter);
    if (opts.sort) params.set('sort', opts.sort);
    return request<GamesResponse>(`/api/systems/${systemId}/games?${params}`);
  },
  regions: (systemId: string) => request<string[]>(`/api/systems/${systemId}/regions`),
  unmatched: (systemId: string) =>
    request<{ id: number; path: string; filename: string; size: number }[]>(
      `/api/systems/${systemId}/unmatched`,
    ),
  game: (gameId: number) => request<GameDetails>(`/api/games/${gameId}`),
  article: (gameId: number) =>
    request<{ article: Article | null }>(`/api/games/${gameId}/article`).then((r) => r.article),
  setMonitored: (gameId: number, monitored: boolean) =>
    request<{ ok: boolean }>(`/api/games/${gameId}/monitored`, {
      method: 'PUT',
      body: JSON.stringify({ monitored }),
    }),
  monitorMissing: (systemId: string, monitored: boolean, region?: string) =>
    request<{ changed: number }>(`/api/systems/${systemId}/monitor-missing`, {
      method: 'PUT',
      body: JSON.stringify({ monitored, region }),
    }),
  wanted: () => request<WantedGame[]>('/api/wanted'),
  search: (opts: { gameId?: number; q?: string }) => {
    const params = new URLSearchParams();
    if (opts.gameId != null) params.set('gameId', String(opts.gameId));
    if (opts.q) params.set('q', opts.q);
    return request<SearchResponse>(`/api/search?${params}`);
  },
  grab: (release: SearchResult, gameId?: number) =>
    request<QueueItem>('/api/grab', {
      method: 'POST',
      body: JSON.stringify({ release, gameId }),
    }),
  queue: () => request<QueueItem[]>('/api/queue'),
  removeQueueItem: (id: number) =>
    request<{ ok: boolean }>(`/api/queue/${id}`, { method: 'DELETE' }),
  history: () => request<HistoryItem[]>('/api/history'),
  indexers: () => request<Indexer[]>('/api/indexers'),
  saveIndexer: (indexer: Partial<Indexer> & { apiKey?: string | null }) =>
    indexer.id
      ? request<Indexer>(`/api/indexers/${indexer.id}`, {
          method: 'PUT',
          body: JSON.stringify(indexer),
        })
      : request<Indexer>('/api/indexers', { method: 'POST', body: JSON.stringify(indexer) }),
  deleteIndexer: (id: number) =>
    request<{ ok: boolean }>(`/api/indexers/${id}`, { method: 'DELETE' }),
  testIndexer: (indexer: Record<string, unknown>) =>
    request<{ ok: boolean }>('/api/indexers/test', {
      method: 'POST',
      body: JSON.stringify(indexer),
    }),
  clients: () => request<DownloadClient[]>('/api/clients'),
  saveClient: (client: Partial<DownloadClient> & { apiKey?: string | null }) =>
    client.id
      ? request<DownloadClient>(`/api/clients/${client.id}`, {
          method: 'PUT',
          body: JSON.stringify(client),
        })
      : request<DownloadClient>('/api/clients', { method: 'POST', body: JSON.stringify(client) }),
  deleteClient: (id: number) =>
    request<{ ok: boolean }>(`/api/clients/${id}`, { method: 'DELETE' }),
  testClient: (client: Record<string, unknown>) =>
    request<{ ok: boolean }>('/api/clients/test', {
      method: 'POST',
      body: JSON.stringify(client),
    }),
  systemStatus: () => request<SystemStatus>('/api/system/status'),
  resources: () => request<Resources>('/api/system/resources'),
  health: () => request<HealthIssue[]>('/api/system/health'),
  tasks: () => request<TaskInfo[]>('/api/system/tasks'),
  runTask: (id: string) =>
    request<{ started: boolean }>(`/api/system/tasks/${id}/run`, { method: 'POST' }),
  logs: (level: LogLevel) => request<LogEntry[]>(`/api/system/logs?level=${level}`),
  folders: () => request<{ folder: string; detected: string | null }[]>('/api/folders'),
  bios: () => request<BiosOverview>('/api/bios'),

  collections: () => request<Collection[]>('/api/collections'),
  collection: (id: number) =>
    request<CollectionContents & { list: CollectionGame[] }>(`/api/collections/${id}`),
  createCollection: (name: string, cardBytes: number | null) =>
    request<Collection>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name, cardBytes }),
    }),
  updateCollection: (
    id: number,
    changes: { name?: string; cardBytes?: number | null; shared?: boolean },
  ) =>
    request<Collection>(`/api/collections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(changes),
    }),
  deleteCollection: (id: number) =>
    request<{ ok: boolean }>(`/api/collections/${id}`, { method: 'DELETE' }),
  addToCollection: (id: number, ids: number[]) =>
    request<CollectionContents & AddResult>(`/api/collections/${id}/add`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  removeFromCollection: (id: number, ids: number[]) =>
    request<CollectionContents>(`/api/collections/${id}/remove`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  suggest: (
    id: number,
    options: {
      kind: SuggestionKind;
      systems: string[];
      spread: boolean;
      deep: boolean;
      bytes?: number;
      max?: number;
    },
  ) =>
    request<Suggestions>(`/api/collections/${id}/suggest`, {
      method: 'POST',
      body: JSON.stringify(options),
    }),
  drives: () => request<Drives>('/api/drives'),
  copyToDrive: (id: number, drive: string, folder: string) =>
    request<CopyJob>(`/api/collections/${id}/copy`, {
      method: 'POST',
      body: JSON.stringify({ drive, folder }),
    }),
  cancelCopy: () => request<{ ok: boolean }>('/api/drives/cancel', { method: 'POST' }),

  settings: () => request<Settings>('/api/settings'),
  saveSettings: (settings: Partial<Settings>) =>
    request<{ ok: boolean }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
};

export function formatBytes(bytes: number | null): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/** Sizes as printed on memory cards, where 1 GB is a billion bytes. */
export function formatCard(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : Number(value.toFixed(1))} ${units[unit]}`;
}
