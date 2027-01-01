import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, WantedGame } from '../api';
import SearchModal from '../components/SearchModal';
import { useSlashFocus } from '../hooks';

export default function Wanted() {
  const [wanted, setWanted] = useState<WantedGame[] | null>(null);
  const [searchGame, setSearchGame] = useState<WantedGame | null>(null);

  const [find, setFind] = useState('');
  const [systemId, setSystemId] = useState('');
  const findRef = useSlashFocus();

  const load = () => api.wanted().then(setWanted).catch(() => setWanted([]));
  useEffect(() => {
    load();
  }, []);

  const unmonitor = async (game: WantedGame) => {
    await api.setMonitored(game.id, false);
    load();
  };

  if (wanted === null) {
    return (
      <div className="empty">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  const systems = [...new Map(wanted.map((g) => [g.systemId, g.systemName]))];
  // the chosen system may drop off the list once its last game is removed
  const system = systems.some(([id]) => id === systemId) ? systemId : '';
  const visible = wanted.filter(
    (g) =>
      (!system || g.systemId === system) &&
      g.name.toLowerCase().includes(find.trim().toLowerCase()),
  );

  return (
    <>
      <div className="toolbar sticky">
        <strong>Wanted</strong>
        <span className="muted">
          {visible.length === wanted.length
            ? `${wanted.length} monitored missing games`
            : `${visible.length} of ${wanted.length} games`}
        </span>
        <div className="spacer" />
        <select
          className="compact"
          aria-label="System"
          value={system}
          onChange={(e) => setSystemId(e.target.value)}
        >
          <option value="">All systems</option>
          {systems.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <input
          ref={findRef}
          type="search"
          className="search"
          placeholder="Find a game…  ( / )"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
      </div>

      {wanted.length === 0 ? (
        <div className="empty">
          <div className="big">🔖</div>
          <p>
            Nothing wanted yet. Open a system, switch to <em>Missing</em>, and use the bookmark
            icon (or "Want all missing") to monitor games.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="empty">No wanted games match.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>System</th>
                <th>Region</th>
                <th style={{ width: 120 }}></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((g) => (
                <tr key={g.id}>
                  <td>
                    <Link
                      className="game-link"
                      to={`/system/${g.systemId}?game=${g.id}`}
                      state={{ fromList: true }}
                    >
                      {g.name}
                    </Link>
                  </td>
                  <td>
                    <Link to={`/system/${g.systemId}`} style={{ color: 'var(--accent)' }}>
                      {g.systemName}
                    </Link>
                  </td>
                  <td className="muted">{g.region ?? '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="tbtn" title="Manual search" onClick={() => setSearchGame(g)}>
                      🔍 Search
                    </button>
                    <button className="tbtn" title="Unmonitor" onClick={() => unmonitor(g)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {searchGame && (
        <SearchModal
          gameId={searchGame.id}
          gameName={searchGame.name}
          onClose={() => setSearchGame(null)}
        />
      )}
    </>
  );
}
