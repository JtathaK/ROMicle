import { useEffect, useRef, useState } from 'react';
import { api, Collection, formatCard, SuggestionKind, Suggestions, System } from '../api';
import { useEscape } from '../hooks';
import { leftOut } from './Collecting';

const GB = 1e9;
const KINDS: [SuggestionKind, string, string][] = [
  ['mix', 'Popular + hidden gems', 'Three well-known games for every lesser-known one that players love'],
  ['popular', 'Most popular', 'The games most people have voted on'],
  ['rated', 'Highest rated', 'The best player scores'],
  ['gems', 'Hidden gems only', 'Well liked, but not widely known'],
];
const SHOWN = 200;

/** Fills a collection with suggestions, after you've looked through them. */
export default function SuggestModal({
  collection,
  onClose,
  onAdded,
}: {
  collection: Collection;
  onClose: () => void;
  onAdded: (note: string) => void;
}) {
  const left = collection.usableBytes === null ? null : Math.max(0, collection.usableBytes - collection.bytes);
  const [systems, setSystems] = useState<System[]>([]);
  const [kind, setKind] = useState<SuggestionKind>('mix');
  const [chosen, setChosen] = useState<string[]>([]);
  const [spread, setSpread] = useState(true);
  const [deep, setDeep] = useState(false);
  const [space, setSpace] = useState(left === null ? '32' : '');
  const [max, setMax] = useState('');
  const [result, setResult] = useState<Suggestions | null>(null);
  const [without, setWithout] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState(SHOWN);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEscape(onClose);

  useEffect(() => {
    api.systems().then((all) => setSystems(all.filter((s) => s.have > 0))).catch(() => {});
  }, []);

  const request = useRef(0);
  useEffect(() => {
    const timer = setTimeout(async () => {
      const mine = ++request.current;
      setLoading(true);
      setError(null);
      try {
        const res = await api.suggest(collection.id, {
          kind,
          systems: chosen,
          spread,
          deep,
          bytes: Number(space) > 0 ? Number(space) * GB : undefined,
          max: Number(max) > 0 ? Math.floor(Number(max)) : undefined,
        });
        if (mine !== request.current) return;
        setResult(res);
        setWithout(new Set());
        setLimit(SHOWN);
      } catch (err) {
        if (mine !== request.current) return;
        setResult(null);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (mine === request.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [collection.id, kind, chosen, spread, deep, space, max]);

  const flip = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  const keeping = result?.games.filter((g) => !without.has(g.ids[0])) ?? [];
  const bytes = keeping.reduce((n, g) => n + g.size, 0);

  const add = async () => {
    setAdding(true);
    try {
      const res = await api.addToCollection(collection.id, keeping.flatMap((g) => g.ids));
      const problem = leftOut(res, res.collection);
      onAdded(`Added ${keeping.length.toLocaleString()} suggested games.${problem ? ` ${problem}.` : ''}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setAdding(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal suggest" role="dialog" aria-label="Suggest games" onClick={(e) => e.stopPropagation()}>
        <header>
          Suggest games
          <button className="close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="body">
          <div className="kinds">
            {KINDS.map(([key, label, about]) => (
              <button
                key={key}
                className={`kind ${kind === key ? 'active' : ''}`}
                aria-pressed={kind === key}
                onClick={() => setKind(key)}
              >
                <strong>{label}</strong>
                <span>{about}</span>
              </button>
            ))}
          </div>

          <div className="chips" role="group" aria-label="Systems">
            <button
              className={`chip ${chosen.length === 0 ? 'active' : ''}`}
              aria-pressed={chosen.length === 0}
              onClick={() => setChosen([])}
            >
              All systems
            </button>
            {systems.map((s) => (
              <button
                key={s.id}
                className={`chip ${chosen.includes(s.id) ? 'active' : ''}`}
                aria-pressed={chosen.includes(s.id)}
                onClick={() => setChosen(flip(chosen, s.id))}
              >
                {s.name}
              </button>
            ))}
          </div>

          <div className="options">
            <label>
              Space to fill
              <input
                type="number"
                min={0}
                step="any"
                value={space}
                placeholder={left === null ? 'GB' : `All ${formatCard(left)} left`}
                onChange={(e) => setSpace(e.target.value)}
              />
              GB
            </label>
            <label>
              At most
              <input
                type="number"
                min={1}
                value={max}
                placeholder="any number of"
                onChange={(e) => setMax(e.target.value)}
              />
              games
            </label>
            {chosen.length !== 1 && (
              <label className="check">
                <input type="checkbox" checked={spread} onChange={(e) => setSpread(e.target.checked)} />
                Share between systems
              </label>
            )}
            {(kind === 'popular' || kind === 'rated' || kind === 'mix') && (
              <label className="check">
                <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} />
                Fill up with lesser-known games too
              </label>
            )}
          </div>

          {error && <p className="error-text">{error}</p>}
          {result && (
            <>
              <p className="muted" style={{ marginBottom: 8 }}>
                {result.games.length === 0
                  ? left !== null && left <= 0
                    ? 'The card is already full.'
                    : 'Nothing in your library fits these choices.'
                  : 'Untick anything you don’t want. Each game is picked once, in its best version.'}
                {result.games.length > 0 && result.ranOut && ' That’s everything suitable, so there’s room left.'}
              </p>
              <div className={`picks ${loading ? 'stale' : ''}`}>
                {result.games.slice(0, limit).map((g) => (
                  <label key={g.ids[0]} className={without.has(g.ids[0]) ? 'off' : ''}>
                    <input
                      type="checkbox"
                      checked={!without.has(g.ids[0])}
                      onChange={() => setWithout(new Set(flip([...without], g.ids[0])))}
                    />
                    <span className="name">
                      {g.label}
                      {g.ids.length > 1 && <span className="muted"> ({g.ids.length} discs)</span>}
                      {g.gem && kind !== 'gems' && <span className="badge purple">Hidden gem</span>}
                    </span>
                    <span className="muted system">{g.systemName}</span>
                    <span className="stars num">{g.rating ? `★ ${g.rating.toFixed(1)}` : ''}</span>
                    <span className="muted num size">{formatCard(g.size)}</span>
                  </label>
                ))}
                {result.games.length > limit && (
                  <button className="load-earlier" onClick={() => setLimit(limit + 500)}>
                    Show more ({(result.games.length - limit).toLocaleString()} not shown)
                  </button>
                )}
              </div>
            </>
          )}
          {!result && loading && <span className="spinner" />}
        </div>
        <footer>
          <span className="muted num" style={{ marginRight: 'auto' }}>
            {keeping.length.toLocaleString()} {keeping.length === 1 ? 'game' : 'games'} · {formatCard(bytes)}
          </span>
          <button className="tbtn" onClick={onClose}>
            Cancel
          </button>
          <button className="tbtn primary" disabled={adding || loading || keeping.length === 0} onClick={add}>
            Add {keeping.length.toLocaleString()} {keeping.length === 1 ? 'game' : 'games'}
          </button>
        </footer>
      </div>
    </div>
  );
}
