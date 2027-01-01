import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AddResult, api, ApiError, Collection, CollectionContents, formatCard } from '../api';
import { useStored } from '../hooks';
import CardBar from './CardBar';

interface Collecting {
  /** the collection that games are being added to, if any */
  collection: Collection | null;
  has: (gameId: number) => boolean;
  toggle: (gameId: number) => Promise<void>;
  addAll: (gameIds: number[]) => Promise<void>;
  start: (collectionId: number) => void;
  stop: () => void;
}

const Context = createContext<Collecting | null>(null);

export const useCollecting = () => useContext(Context)!;

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** Says what didn't go in, and why. */
export function leftOut(result: AddResult, collection: Collection): string | null {
  const notes: string[] = [];
  if (result.tooBig > 0) {
    const left = Math.max(0, (collection.usableBytes ?? 0) - collection.bytes);
    notes.push(
      result.tooBig === 1 && result.added === 0
        ? `That one doesn't fit: ${formatCard(left)} left`
        : `${plural(result.tooBig, 'game')} didn't fit`,
    );
  }
  if (result.notOwned > 0) notes.push(`${plural(result.notOwned, 'game')} aren't in your library`);
  return notes.join('. ') || null;
}

/** Remembers which collection is being filled while you browse the library. */
export function CollectingProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useStored<number | null>('collecting', null);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [ids, setIds] = useState<Set<number>>(new Set());
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>();
  // only the newest answer counts when several games are clicked quickly
  const newest = useRef(0);

  const say = (text: string | null, bad = false) => {
    clearTimeout(noteTimer.current);
    setNote(text ? { text, bad } : null);
    if (text) noteTimer.current = setTimeout(() => setNote(null), 6000);
  };

  useEffect(() => {
    const request = ++newest.current;
    setCollection(null);
    setIds(new Set());
    say(null);
    if (id === null) return;
    api.collection(id).then(
      (res) => {
        if (request !== newest.current) return;
        setCollection(res.collection);
        setIds(new Set(res.gameIds));
      },
      (err) => {
        if (err instanceof ApiError && err.status === 404) setId(null);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const change = async (gameIds: number[], adding: boolean) => {
    if (id === null) return;
    const request = ++newest.current;
    setIds((prev) => {
      const next = new Set(prev);
      if (gameIds.length === 1) adding ? next.add(gameIds[0]) : next.delete(gameIds[0]);
      return next;
    });
    try {
      const res = adding
        ? await api.addToCollection(id, gameIds)
        : await api.removeFromCollection(id, gameIds);
      if ('added' in res) {
        const result = res as CollectionContents & AddResult;
        const problem = leftOut(result, result.collection);
        const added = result.added;
        if (problem) say(gameIds.length > 1 ? `Added ${plural(added, 'game')}. ${problem}.` : `${problem}.`, true);
        else say(gameIds.length > 1 ? `Added ${plural(added, 'game')}.` : null);
      }
      if (request !== newest.current) return;
      setCollection(res.collection);
      setIds(new Set(res.gameIds));
    } catch (err) {
      say(err instanceof Error ? err.message : String(err), true);
      const res = await api.collection(id).catch(() => null);
      if (!res || request !== newest.current) return;
      setCollection(res.collection);
      setIds(new Set(res.gameIds));
    }
  };

  const has = useCallback((gameId: number) => ids.has(gameId), [ids]);
  return (
    <Context.Provider
      value={{
        collection,
        has,
        toggle: (gameId) => change([gameId], !ids.has(gameId)),
        addAll: (gameIds) => change(gameIds, true),
        start: setId,
        stop: () => setId(null),
      }}
    >
      {children}
      {collection && (
        <div className="collecting-bar" role="status">
          <div className="what">
            <span className="muted">Adding to</span> <strong>{collection.name}</strong>
            <span className="muted"> · {plural(collection.games, 'game')}</span>
          </div>
          <CardBar collection={collection} />
          {note && <span className={note.bad ? 'warn-text' : 'success-text'}>{note.text}</span>}
          <Link className="tbtn primary" to={`/collections/${collection.id}`} onClick={() => setId(null)}>
            Done
          </Link>
        </div>
      )}
    </Context.Provider>
  );
}

/** + / ✓ on a game, while a collection is being filled. */
export function CollectButton({ gameId, name }: { gameId: number; name: string }) {
  const { collection, has, toggle } = useCollecting();
  const inside = has(gameId);
  const label = `${inside ? 'Remove' : 'Add'} ${name} ${inside ? 'from' : 'to'} ${collection?.name}`;
  return (
    <button
      className={`collect ${inside ? 'on' : ''}`}
      aria-pressed={inside}
      aria-label={label}
      title={label}
      onClick={() => toggle(gameId)}
    >
      {inside ? '✓' : '+'}
    </button>
  );
}
