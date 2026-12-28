import { XMLParser } from 'fast-xml-parser';
import { db } from './db.js';
import { errorText, log } from './log.js';

export interface IndexerRow {
  id: number;
  name: string;
  type: 'newznab' | 'torznab';
  url: string;
  api_key: string | null;
  categories: string | null;
  enabled: number;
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

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  isArray: (name) => name === 'item' || name === 'newznab:attr' || name === 'torznab:attr',
});

export function listIndexers(): IndexerRow[] {
  return db.prepare('SELECT * FROM indexers ORDER BY name').all() as unknown as IndexerRow[];
}

function apiUrl(indexer: IndexerRow, params: Record<string, string>): string {
  const base = indexer.url.replace(/\/+$/, '');
  const url = new URL(base.endsWith('/api') ? base : `${base}/api`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (indexer.api_key) url.searchParams.set('apikey', indexer.api_key);
  return url.toString();
}

function attrValue(item: Record<string, unknown>, kind: string, name: string): string | null {
  const attrs = item[`${kind}:attr`];
  if (!Array.isArray(attrs)) return null;
  for (const attr of attrs) {
    if (attr?.['@_name'] === name) return String(attr['@_value']);
  }
  return null;
}

function parseResults(indexer: IndexerRow, xml: string): SearchResult[] {
  const doc = parser.parse(xml);
  const items = doc?.rss?.channel?.item ?? [];
  const results: SearchResult[] = [];
  for (const item of items) {
    const title = typeof item.title === 'string' ? item.title : String(item.title ?? '');
    if (!title) continue;

    let downloadUrl: string | null = null;
    if (typeof item.link === 'string' && item.link) downloadUrl = item.link;
    const enclosureUrl = item.enclosure?.['@_url'];
    if (typeof enclosureUrl === 'string' && enclosureUrl) downloadUrl = enclosureUrl;
    if (!downloadUrl) continue;

    let size: number | null = null;
    const sizeAttr =
      attrValue(item, 'newznab', 'size') ?? attrValue(item, 'torznab', 'size');
    if (sizeAttr) size = Number(sizeAttr);
    else if (item.enclosure?.['@_length']) size = Number(item.enclosure['@_length']);
    else if (item.size) size = Number(item.size);
    if (size !== null && !Number.isFinite(size)) size = null;

    const pubDate = typeof item.pubDate === 'string' ? item.pubDate : null;
    let publishDate: string | null = null;
    let ageDays: number | null = null;
    if (pubDate) {
      const d = new Date(pubDate);
      if (!Number.isNaN(d.getTime())) {
        publishDate = d.toISOString();
        ageDays = Math.max(0, Math.round((Date.now() - d.getTime()) / 86400000));
      }
    }

    const seedersAttr = attrValue(item, 'torznab', 'seeders');
    const peersAttr = attrValue(item, 'torznab', 'peers');

    results.push({
      indexerId: indexer.id,
      indexer: indexer.name,
      protocol: indexer.type === 'torznab' ? 'torrent' : 'usenet',
      title,
      size,
      publishDate,
      ageDays,
      seeders: seedersAttr != null ? Number(seedersAttr) : null,
      leechers: peersAttr != null ? Number(peersAttr) : null,
      downloadUrl,
    });
  }
  return results;
}

export async function searchIndexer(
  indexer: IndexerRow,
  query: string,
): Promise<SearchResult[]> {
  const params: Record<string, string> = { t: 'search', q: query };
  if (indexer.categories) params.cat = indexer.categories;
  const res = await fetch(apiUrl(indexer, params), { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${indexer.name}: HTTP ${res.status}`);
  return parseResults(indexer, await res.text());
}

export async function searchAll(
  query: string,
): Promise<{ results: SearchResult[]; errors: string[] }> {
  const indexers = listIndexers().filter((i) => i.enabled);
  const errors: string[] = [];
  const settled = await Promise.allSettled(indexers.map((i) => searchIndexer(i, query)));
  const results: SearchResult[] = [];
  settled.forEach((outcome, i) => {
    if (outcome.status === 'fulfilled') results.push(...outcome.value);
    else {
      const reason = errorText(outcome.reason);
      errors.push(`${indexers[i].name}: ${reason}`);
      log.warn('Search', `${indexers[i].name} failed: ${reason}`);
    }
  });
  log.info('Search', `“${query}”: ${results.length} results from ${indexers.length} indexers`);
  // usenet parity with arr apps: sort by seeders desc for torrents, then age
  results.sort((a, b) => (b.seeders ?? 0) - (a.seeders ?? 0) || (a.ageDays ?? 0) - (b.ageDays ?? 0));
  return { results, errors };
}

export async function testIndexer(indexer: Omit<IndexerRow, 'id' | 'enabled'>): Promise<void> {
  const fake: IndexerRow = { ...indexer, id: 0, enabled: 1 };
  const res = await fetch(apiUrl(fake, { t: 'caps' }), { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes('<caps') && !text.includes('<server')) {
    throw new Error('Response does not look like a Newznab/Torznab caps document');
  }
}
