import { db } from './db.js';

export interface ClientRow {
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

export function listClients(): ClientRow[] {
  return db.prepare('SELECT * FROM download_clients ORDER BY name').all() as unknown as ClientRow[];
}

export function clientForProtocol(protocol: 'usenet' | 'torrent'): ClientRow | undefined {
  const wanted = protocol === 'usenet' ? 'sabnzbd' : 'qbittorrent';
  return listClients().find((c) => c.enabled && c.type === wanted);
}

const baseOf = (host: string) => host.replace(/\/+$/, '');

// ---------------------------------------------------------------- SABnzbd

async function sabApi(client: ClientRow, params: Record<string, string>): Promise<any> {
  const url = new URL(`${baseOf(client.host)}/api`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('apikey', client.api_key ?? '');
  url.searchParams.set('output', 'json');
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`SABnzbd HTTP ${res.status}`);
  return res.json();
}

export async function sabAddUrl(
  client: ClientRow,
  nzbUrl: string,
  title: string,
): Promise<string | null> {
  const json = await sabApi(client, {
    mode: 'addurl',
    name: nzbUrl,
    nzbname: title,
    cat: client.category ?? 'romicle',
  });
  if (json.status === false) throw new Error(json.error ?? 'SABnzbd rejected the NZB');
  return json.nzo_ids?.[0] ?? null;
}

export interface SabItemStatus {
  externalId: string;
  status: 'downloading' | 'completed' | 'failed';
  progress: number; // 0..100
  storage: string | null;
  error: string | null;
}

export async function sabStatuses(client: ClientRow): Promise<SabItemStatus[]> {
  const out: SabItemStatus[] = [];
  const queueJson = await sabApi(client, { mode: 'queue' });
  for (const slot of queueJson.queue?.slots ?? []) {
    out.push({
      externalId: slot.nzo_id,
      status: 'downloading',
      progress: Number(slot.percentage ?? 0),
      storage: null,
      error: null,
    });
  }
  const historyJson = await sabApi(client, { mode: 'history', limit: '100' });
  for (const slot of historyJson.history?.slots ?? []) {
    const failed = slot.status === 'Failed';
    out.push({
      externalId: slot.nzo_id,
      status: failed ? 'failed' : slot.status === 'Completed' ? 'completed' : 'downloading',
      progress: failed ? 0 : 100,
      storage: slot.storage ?? null,
      error: failed ? (slot.fail_message || 'Download failed') : null,
    });
  }
  return out;
}

export async function sabTest(client: ClientRow): Promise<void> {
  const json = await sabApi(client, { mode: 'version' });
  if (!json.version) throw new Error('Unexpected response from SABnzbd');
}

// ------------------------------------------------------------ qBittorrent

const qbitSessions = new Map<number, string>(); // client id → SID cookie

async function qbitLogin(client: ClientRow): Promise<string> {
  const res = await fetch(`${baseOf(client.host)}/api/v2/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      username: client.username ?? '',
      password: client.password ?? '',
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.text();
  if (!res.ok || body.trim() !== 'Ok.') throw new Error('qBittorrent login failed');
  const cookie = res.headers.get('set-cookie');
  const sid = cookie?.match(/SID=([^;]+)/)?.[1];
  if (!sid) throw new Error('qBittorrent did not return a session cookie');
  qbitSessions.set(client.id, sid);
  return sid;
}

async function qbitFetch(
  client: ClientRow,
  apiPath: string,
  init?: RequestInit,
  retried = false,
): Promise<Response> {
  let sid = qbitSessions.get(client.id);
  if (!sid) sid = await qbitLogin(client);
  const res = await fetch(`${baseOf(client.host)}${apiPath}`, {
    ...init,
    headers: { ...(init?.headers as Record<string, string>), Cookie: `SID=${sid}` },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 403 && !retried) {
    qbitSessions.delete(client.id);
    return qbitFetch(client, apiPath, init, true);
  }
  return res;
}

export async function qbitAddUrl(client: ClientRow, torrentUrl: string): Promise<void> {
  const res = await qbitFetch(client, '/api/v2/torrents/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      urls: torrentUrl,
      category: client.category ?? 'romicle',
    }),
  });
  const body = await res.text();
  if (!res.ok || body.trim() === 'Fails.') throw new Error('qBittorrent rejected the torrent');
}

export interface QbitTorrent {
  hash: string;
  name: string;
  progress: number; // 0..1
  state: string;
  content_path: string;
  added_on: number;
}

export async function qbitTorrents(client: ClientRow): Promise<QbitTorrent[]> {
  const params = new URLSearchParams({ category: client.category ?? 'romicle' });
  const res = await qbitFetch(client, `/api/v2/torrents/info?${params}`);
  if (!res.ok) throw new Error(`qBittorrent HTTP ${res.status}`);
  return (await res.json()) as QbitTorrent[];
}

export async function qbitTest(client: ClientRow): Promise<void> {
  const res = await qbitFetch(client, '/api/v2/app/version');
  if (!res.ok) throw new Error(`qBittorrent HTTP ${res.status}`);
}

export async function testClient(client: ClientRow): Promise<void> {
  if (client.type === 'sabnzbd') return sabTest(client);
  return qbitTest(client);
}
