// Mock Newznab indexer + SABnzbd + qBittorrent for local testing of the
// search → grab → download → import pipeline. Run: node dev/mock-services.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 9999;
const here = path.dirname(fileURLToPath(import.meta.url));
const downloadsDir = path.join(here, 'downloads');

// state: nzo_id → { name, polls }
const sabJobs = new Map();
let jobCounter = 0;
const qbitTorrents = [];

function rss(items) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/" xmlns:torznab="http://torznab.com/schemas/2015/feed">
<channel><title>Mock Indexer</title>
${items.join('\n')}
</channel></rss>`;
}

function nzbItem(title, size) {
  return `<item>
    <title>${title}</title>
    <guid>http://localhost:${PORT}/nzb/${encodeURIComponent(title)}</guid>
    <link>http://localhost:${PORT}/nzb/${encodeURIComponent(title)}.nzb</link>
    <pubDate>${new Date(Date.now() - 86400000 * 3).toUTCString()}</pubDate>
    <enclosure url="http://localhost:${PORT}/nzb/${encodeURIComponent(title)}.nzb" length="${size}" type="application/x-nzb"/>
    <newznab:attr name="size" value="${size}"/>
  </item>`;
}

function torrentItem(title, size, seeders) {
  return `<item>
    <title>${title}</title>
    <guid>http://localhost:${PORT}/torrent/${encodeURIComponent(title)}</guid>
    <link>http://localhost:${PORT}/torrent/${encodeURIComponent(title)}.torrent</link>
    <pubDate>${new Date(Date.now() - 86400000 * 30).toUTCString()}</pubDate>
    <enclosure url="http://localhost:${PORT}/torrent/${encodeURIComponent(title)}.torrent" length="${size}" type="application/x-bittorrent"/>
    <torznab:attr name="size" value="${size}"/>
    <torznab:attr name="seeders" value="${seeders}"/>
    <torznab:attr name="peers" value="${seeders + 4}"/>
  </item>`;
}

function completeSabJob(job) {
  // create the "completed download": a folder holding a fake rom
  const dir = path.join(downloadsDir, 'romicle', job.name);
  fs.mkdirSync(dir, { recursive: true });
  const romName = job.name.replace(/\.(nzb|torrent)$/i, '') + '.sfc';
  fs.writeFileSync(path.join(dir, romName), `downloaded rom: ${romName}`);
  fs.writeFileSync(path.join(dir, 'release.nfo'), 'mock nfo');
  return dir;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  console.log(req.method, p, url.search);

  // ---------------------------------------------------------- newznab
  if (p === '/newznab/api') {
    const t = url.searchParams.get('t');
    res.setHeader('Content-Type', 'application/xml');
    if (t === 'caps') {
      res.end('<caps><server title="Mock"/><searching><search available="yes"/></searching></caps>');
    } else {
      const q = url.searchParams.get('q') ?? '';
      const base = q.replace(/[^a-zA-Z0-9 .'-]/g, '').trim() || 'Unknown Game';
      res.end(
        rss([
          nzbItem(`${base} (USA) [No-Intro] REPACK`, 4 * 1024 * 1024),
          nzbItem(`${base} ROM Collection Vol 1`, 48 * 1024 * 1024),
        ]),
      );
    }
    return;
  }

  // ---------------------------------------------------------- torznab
  if (p === '/torznab/api') {
    const t = url.searchParams.get('t');
    res.setHeader('Content-Type', 'application/xml');
    if (t === 'caps') {
      res.end('<caps><server title="MockTor"/><searching><search available="yes"/></searching></caps>');
    } else {
      const q = url.searchParams.get('q') ?? '';
      const base = q.replace(/[^a-zA-Z0-9 .'-]/g, '').trim() || 'Unknown Game';
      res.end(rss([torrentItem(`${base} (USA) (Rev 1) [nointro]`, 6 * 1024 * 1024, 42)]));
    }
    return;
  }

  // ---------------------------------------------------------- sabnzbd
  if (p === '/sab/api') {
    const mode = url.searchParams.get('mode');
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'version') {
      res.end(JSON.stringify({ version: '4.3.0-mock' }));
    } else if (mode === 'addurl') {
      const name = url.searchParams.get('nzbname') ?? `job-${jobCounter}`;
      const id = `SABnzbd_nzo_mock${++jobCounter}`;
      sabJobs.set(id, { name, polls: 0 });
      res.end(JSON.stringify({ status: true, nzo_ids: [id] }));
    } else if (mode === 'queue') {
      const slots = [];
      for (const [id, job] of sabJobs) {
        job.polls++;
        if (job.polls <= 2) {
          slots.push({ nzo_id: id, status: 'Downloading', percentage: String(job.polls * 40) });
        }
      }
      res.end(JSON.stringify({ queue: { slots } }));
    } else if (mode === 'history') {
      const slots = [];
      for (const [id, job] of sabJobs) {
        if (job.polls > 2) {
          slots.push({ nzo_id: id, status: 'Completed', storage: completeSabJob(job) });
        }
      }
      res.end(JSON.stringify({ history: { slots } }));
    } else {
      res.end(JSON.stringify({ status: false, error: `unknown mode ${mode}` }));
    }
    return;
  }

  // ------------------------------------------------------- qbittorrent
  if (p === '/qbit/api/v2/auth/login') {
    res.setHeader('Set-Cookie', 'SID=mocksession; path=/');
    res.end('Ok.');
    return;
  }
  if (p === '/qbit/api/v2/app/version') {
    res.end('v5.0.0-mock');
    return;
  }
  if (p === '/qbit/api/v2/torrents/add') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const params = new URLSearchParams(body);
      const urls = params.get('urls') ?? '';
      const name = decodeURIComponent(path.basename(urls)).replace(/\.torrent$/i, '');
      const dir = path.join(downloadsDir, 'romicle', name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${name}.sfc`), `downloaded torrent rom: ${name}`);
      qbitTorrents.push({
        hash: `mockhash${qbitTorrents.length + 1}`,
        name,
        progress: 1,
        state: 'uploading',
        content_path: dir,
        added_on: Math.floor(Date.now() / 1000),
      });
      res.end('');
    });
    return;
  }
  if (p === '/qbit/api/v2/torrents/info') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(qbitTorrents));
    return;
  }

  // fake nzb/torrent payloads
  if (p.startsWith('/nzb/') || p.startsWith('/torrent/')) {
    res.end('mock payload');
    return;
  }

  res.statusCode = 404;
  res.end('not found');
});

server.listen(PORT, () => console.log(`mock services on http://localhost:${PORT}`));
