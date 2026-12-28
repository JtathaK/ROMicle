import { useEffect, useState } from 'react';
import { api, formatBytes, SearchResult } from '../api';
import { useEscape } from '../hooks';

interface Props {
  gameId?: number;
  gameName: string;
  initialQuery?: string;
  onClose: () => void;
}

export default function SearchModal({ gameId, gameName, initialQuery, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery ?? '');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [grabbed, setGrabbed] = useState<Set<string>>(new Set());
  const [grabError, setGrabError] = useState<string | null>(null);

  useEscape(onClose);

  const runSearch = async (q?: string) => {
    setLoading(true);
    setResults(null);
    setErrors([]);
    setGrabError(null);
    try {
      const res = await api.search(q ? { q } : gameId != null ? { gameId } : { q: query });
      setQuery(res.query);
      setResults(res.results);
      setErrors(res.errors);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : String(err)]);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grab = async (release: SearchResult) => {
    setGrabError(null);
    try {
      await api.grab(release, gameId);
      setGrabbed((prev) => new Set(prev).add(release.downloadUrl));
    } catch (err) {
      setGrabError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          🔍 Search — {gameName}
          <button className="close" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="body">
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch(query)}
              placeholder="Search query"
            />
            <button className="tbtn primary" onClick={() => runSearch(query)} disabled={loading}>
              Search
            </button>
          </div>

          {errors.map((e, i) => (
            <p key={i} className="error-text" style={{ marginBottom: 8 }}>
              ⚠ {e}
            </p>
          ))}
          {grabError && (
            <p className="error-text" style={{ marginBottom: 8 }}>
              ⚠ {grabError}
            </p>
          )}

          {loading && (
            <div className="empty">
              <span className="spinner" /> Searching indexers…
            </div>
          )}

          {results && results.length === 0 && !loading && (
            <div className="empty">
              No results.
              {errors.length === 0 && ' Try editing the query — release names rarely match exactly.'}
            </div>
          )}

          {results && results.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Title</th>
                    <th>Indexer</th>
                    <th>Size</th>
                    <th>Age</th>
                    <th>Peers</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <span className={`badge ${r.protocol === 'usenet' ? 'blue' : 'green'}`}>
                          {r.protocol === 'usenet' ? 'nzb' : 'torrent'}
                        </span>
                      </td>
                      <td style={{ maxWidth: 420, wordBreak: 'break-all' }}>{r.title}</td>
                      <td className="muted">{r.indexer}</td>
                      <td>{formatBytes(r.size)}</td>
                      <td className="muted">{r.ageDays != null ? `${r.ageDays}d` : '—'}</td>
                      <td className="muted">
                        {r.seeders != null ? `${r.seeders}/${r.leechers ?? 0}` : '—'}
                      </td>
                      <td>
                        {grabbed.has(r.downloadUrl) ? (
                          <span className="success-text">✓ sent</span>
                        ) : (
                          <button className="tbtn" title="Send to download client" onClick={() => grab(r)}>
                            ⬇
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
