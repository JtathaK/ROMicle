import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, System } from '../api';
import { useEscape, useSlashFocus, useStored } from '../hooks';

function SystemArt({ systemId, name }: { systemId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="placeholder" style={{ fontSize: 15, color: 'var(--text)' }}>
        {name}
      </div>
    );
  }
  return (
    <img
      className="system-icon"
      src={`/api/system-art/${systemId}`}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function AddSystemModal({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [defs, setDefs] = useState<{ id: string; name: string; added: boolean }[]>([]);
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.systemDefs().then(setDefs);
  }, []);

  const add = async (id: string) => {
    if (adding) return;
    setAdding(id);
    setError(null);
    try {
      await api.addSystem(id);
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setAdding(null);
    }
  };

  useEscape(() => !adding && onClose());

  const visible = defs.filter(
    (d) => !d.added && d.name.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="modal-overlay" onClick={() => !adding && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          ➕ Add System
          <button className="close" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="body">
          <input
            placeholder="Search systems…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={{ marginBottom: 14 }}
            autoFocus
          />
          {error && (
            <p className="error-text" style={{ marginBottom: 10 }}>
              ⚠ {error}
            </p>
          )}
          {adding && (
            <p className="muted" style={{ marginBottom: 10 }}>
              <span className="spinner" /> Adding system and downloading its game database — this
              can take a moment for large systems…
            </p>
          )}
          <div className="add-system-list">
            {visible.map((d) => (
              <button
                key={d.id}
                className={`add-system-item ${adding && adding !== d.id ? 'disabled' : ''}`}
                onClick={() => add(d.id)}
                disabled={!!adding}
              >
                <SystemIcon systemId={d.id} />
                <span>{adding === d.id ? <span className="spinner" /> : null} {d.name}</span>
              </button>
            ))}
            {visible.length === 0 && <p className="muted">No systems match.</p>}
          </div>
          <p className="hint" style={{ marginTop: 14 }}>
            Adding a system creates its folder inside your ROM library (or reuses an existing
            matching folder) and downloads the full game list so you can track and search for
            missing games.
          </p>
        </div>
      </div>
    </div>
  );
}

function SystemIcon({ systemId }: { systemId: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className="noicon">🕹️</div>;
  return <img src={`/api/system-art/${systemId}`} alt="" onError={() => setFailed(true)} />;
}

type Sort = 'name' | 'complete' | 'owned' | 'wanted';

const pct = (s: System) => (s.total > 0 ? s.have / s.total : 0);
const SORTS: Record<Sort, { label: string; compare: (a: System, b: System) => number }> = {
  name: { label: 'Name', compare: () => 0 }, // the server already sorts by name
  complete: { label: 'Most complete', compare: (a, b) => pct(b) - pct(a) },
  owned: { label: 'Most games owned', compare: (a, b) => b.have - a.have },
  wanted: { label: 'Most wanted', compare: (a, b) => b.wanted - a.wanted },
};

export default function Systems() {
  const [find, setFind] = useState('');
  const [storedSort, setSort] = useStored<Sort>('systemSort', 'name');
  const sort = SORTS[storedSort] ? storedSort : 'name';
  const findRef = useSlashFocus();
  const [systems, setSystems] = useState<System[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const load = () => api.systems().then(setSystems).catch(() => setSystems([]));

  useEffect(() => {
    load();
    const interval = setInterval(load, 8000);
    return () => clearInterval(interval);
  }, []);

  const rescan = async () => {
    setScanning(true);
    try {
      await api.scan();
      setTimeout(load, 1500);
    } finally {
      setTimeout(() => setScanning(false), 1500);
    }
  };

  if (systems === null) {
    return (
      <div className="empty">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  const visible = systems
    .filter((s) => `${s.name} ${s.folder}`.toLowerCase().includes(find.trim().toLowerCase()))
    .sort(SORTS[sort].compare);
  const owned = systems.reduce((n, s) => n + s.have, 0);

  return (
    <>
      <div className="toolbar">
        <button className="tbtn primary" onClick={() => setAddOpen(true)}>
          ➕ Add System
        </button>
        <button className="tbtn" onClick={rescan} disabled={scanning}>
          🔄 Rescan Library
        </button>
        <div className="spacer" />
        <span className="muted">
          {systems.length} systems · {owned.toLocaleString()} games
        </span>
        <select
          className="compact"
          aria-label="Sort systems"
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
        >
          {(Object.keys(SORTS) as Sort[]).map((k) => (
            <option key={k} value={k}>
              Sort: {SORTS[k].label}
            </option>
          ))}
        </select>
        <input
          ref={findRef}
          type="search"
          className="search"
          placeholder="Find a system…  ( / )"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      </div>

      {systems.length === 0 ? (
        <div className="empty">
          <div className="big">🕹️</div>
          <p>
            No systems yet. ROMicle detects one folder per system inside your ROM folder (e.g.{' '}
            <span className="mono">roms/snes</span>, <span className="mono">roms/gba</span>) —
            or add one manually.
          </p>
          <p>
            <button className="tbtn primary" onClick={() => setAddOpen(true)}>
              ➕ Add System
            </button>{' '}
            <button className="tbtn" onClick={rescan}>
              Scan now
            </button>
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty">No systems match “{find}”.</div>
      ) : (
        <div className="poster-grid">
          {visible.map((s) => {
            const pct = s.total > 0 ? Math.round((s.have / s.total) * 100) : 0;
            return (
              <Link to={`/system/${s.id}`} key={s.id} className="poster-card">
                <div className="art">
                  <SystemArt systemId={s.id} name={s.name} />
                </div>
                <div className="meta">
                  <div className="title" title={s.name}>
                    {s.name}
                  </div>
                  <div className="sub">
                    {s.have} / {s.total} games
                  </div>
                  <div style={{ margin: '6px 0' }}>
                    <div className={`progress ${pct < 30 ? 'danger' : pct < 80 ? 'warn' : ''}`}>
                      <div style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="sub">
                    {pct}% · <span className="mono">{s.folder}</span>
                    {s.wanted > 0 && (
                      <>
                        {' · '}
                        <span style={{ color: 'var(--accent)' }}>{s.wanted} wanted</span>
                      </>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {addOpen && <AddSystemModal onClose={() => setAddOpen(false)} onAdded={load} />}
    </>
  );
}
