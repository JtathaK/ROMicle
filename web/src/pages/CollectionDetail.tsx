import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, Collection, CollectionGame, formatCard } from '../api';
import CardBar from '../components/CardBar';
import { useCollecting } from '../components/Collecting';
import CollectionExport from '../components/CollectionExport';
import CollectionForm from '../components/CollectionForm';
import SuggestModal from '../components/SuggestModal';
import { usePoll, useStored } from '../hooks';

type Order = 'name' | 'system' | 'size' | 'rating' | 'year';
const ORDERS: [Order, string][] = [
  ['name', 'Name'],
  ['system', 'System'],
  ['size', 'Largest first'],
  ['rating', 'Highest rated'],
  ['year', 'Oldest first'],
];
const COMPARE: Record<Order, (a: CollectionGame, b: CollectionGame) => number> = {
  name: () => 0, // they arrive in this order
  system: (a, b) => a.systemName.localeCompare(b.systemName),
  size: (a, b) => (b.size ?? 0) - (a.size ?? 0),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  year: (a, b) => (a.year ?? 9999) - (b.year ?? 9999),
};
const SHOWN = 200;

export default function CollectionDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { start } = useCollecting();
  const [collection, setCollection] = useState<Collection | null>(null);
  const [games, setGames] = useState<CollectionGame[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'edit' | 'suggest' | null>(null);
  const [system, setSystem] = useState<string | null>(null);
  const [order, setOrder] = useStored<Order>('collectionOrder', 'name');
  const [limit, setLimit] = useState(SHOWN);

  const newest = useRef(0);
  const load = async () => {
    const mine = ++newest.current;
    try {
      const res = await api.collection(id);
      if (mine !== newest.current) return;
      setCollection(res.collection);
      setGames(res.list);
      setError(null);
    } catch (err) {
      if (mine !== newest.current) return;
      setError(err instanceof Error ? err.message : String(err));
      if (err instanceof ApiError && err.status === 404) setCollection(null);
    }
  };
  const updating = collection?.share?.updating ?? false;
  usePoll(load, updating ? 1000 : 15000, updating);

  const shown = useMemo(
    () =>
      games.filter((g) => !system || g.systemId === system).sort(COMPARE[order] ?? COMPARE.name),
    [games, system, order],
  );

  const remove = async (ids: number[]) => {
    setNote(null);
    try {
      const gone = new Set(ids);
      setGames((list) => list.filter((g) => !gone.has(g.id)));
      await api.removeFromCollection(id, ids);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    await load();
  };

  const removeCollection = async () => {
    const shared = collection?.share ? ' Its network folder goes too.' : '';
    if (!window.confirm(`Delete the collection “${collection?.name}”?${shared} Your ROMs stay where they are.`)) {
      return;
    }
    try {
      await api.deleteCollection(id);
      navigate('/collections');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!collection) {
    return error ? (
      <div className="empty">
        <p>⚠ {error}</p>
        <Link className="tbtn" to="/collections">
          ← Collections
        </Link>
      </div>
    ) : (
      <span className="spinner" />
    );
  }
  const current = collection.systems.find((s) => s.id === system);
  const lost = games.filter((g) => g.files === 0).length;

  return (
    <>
      <div className="panel collection-head">
        <div className="top">
          <Link className="tbtn" to="/collections">
            ← Collections
          </Link>
          <h2>{collection.name}</h2>
          <span className="muted num">
            {collection.games.toLocaleString()} {collection.games === 1 ? 'game' : 'games'}
          </span>
        </div>
        <CardBar collection={collection} />
        <div className="actions">
          <button
            className="tbtn primary"
            onClick={() => {
              start(id);
              navigate('/');
            }}
          >
            + Add games
          </button>
          <button className="tbtn primary" onClick={() => setDialog('suggest')}>
            ✨ Suggest games
          </button>
          <button className="tbtn" onClick={() => setDialog('edit')}>
            Name and size
          </button>
          <button className="tbtn" onClick={removeCollection}>
            Delete
          </button>
        </div>
        {note && <p className="success-text">{note}</p>}
        {error && <p className="error-text">⚠ {error}</p>}
      </div>

      <CollectionExport collection={collection} onChange={load} />

      {games.length === 0 ? (
        <div className="empty">
          Nothing in here yet. Add games from your library, or get suggestions to fill the card.
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="chips">
              <button className={`chip ${current ? '' : 'active'}`} onClick={() => setSystem(null)}>
                All
              </button>
              {collection.systems.map((s) => (
                <button
                  key={s.id}
                  className={`chip ${current?.id === s.id ? 'active' : ''}`}
                  onClick={() => setSystem(s.id)}
                >
                  {s.name}{' '}
                  <span className="muted num">
                    {s.games.toLocaleString()} · {formatCard(s.bytes)}
                  </span>
                </button>
              ))}
            </div>
            <div className="spacer" />
            <select
              className="compact"
              aria-label="Sort games"
              value={order}
              onChange={(e) => setOrder(e.target.value as Order)}
            >
              {ORDERS.map(([key, label]) => (
                <option key={key} value={key}>
                  Sort: {label}
                </option>
              ))}
            </select>
            {current && (
              <button
                className="tbtn"
                onClick={() => {
                  if (!window.confirm(`Take all ${current.name} games out of this collection?`)) return;
                  setSystem(null);
                  void remove(shown.map((g) => g.id));
                }}
              >
                Remove these {shown.length.toLocaleString()}
              </button>
            )}
          </div>
          {lost > 0 && (
            <p className="region-note">
              {lost} {lost === 1 ? 'game is' : 'games are'} no longer in your library, so{' '}
              {lost === 1 ? "it's" : "they're"} left out.
            </p>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>System</th>
                  <th>Year</th>
                  <th>Rating</th>
                  <th className="num">Size</th>
                  <th style={{ width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, limit).map((g) => (
                  <tr key={g.id}>
                    <td title={g.name}>
                      <Link className="game-link" to={`/system/${g.systemId}?game=${g.id}`} state={{ fromList: true }}>
                        {g.label}
                      </Link>
                    </td>
                    <td className="muted">{g.systemName}</td>
                    <td className="muted">{g.year ?? '—'}</td>
                    <td>{g.rating ? <span className="stars">★ {g.rating.toFixed(1)}</span> : '—'}</td>
                    <td className="num">
                      {g.files === 0 ? <span className="badge red">No file</span> : formatCard(g.size ?? 0)}
                    </td>
                    <td>
                      <button
                        className="tbtn"
                        title="Remove from collection"
                        aria-label={`Remove ${g.label}`}
                        onClick={() => remove([g.id])}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length > limit && (
            <button className="load-earlier" style={{ marginTop: 14 }} onClick={() => setLimit(limit + 500)}>
              Show more ({(shown.length - limit).toLocaleString()} not shown)
            </button>
          )}
        </>
      )}

      {dialog === 'edit' && (
        <CollectionForm
          collection={collection}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {dialog === 'suggest' && (
        <SuggestModal
          collection={collection}
          onClose={() => setDialog(null)}
          onAdded={(text) => {
            setDialog(null);
            setNote(text);
            void load();
          }}
        />
      )}
    </>
  );
}
