import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Article, Collection, formatBytes, Game, GameDetails } from '../api';
import { useEscape, usePoll } from '../hooks';
import { CollectButton, leftOut, useCollecting } from './Collecting';
import SearchPanel from './SearchPanel';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** An image that isn't there takes up no space. */
function Shot({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img src={src} alt={alt} onError={() => setFailed(true)} />;
}

function factRows(game: GameDetails, article: Article | null): [string, string][] {
  const { facts } = game;
  const more = article?.facts ?? {};
  const released = facts.year
    ? [facts.month && MONTHS[facts.month - 1], facts.year].filter(Boolean).join(' ')
    : undefined;
  const rows: [string, string | undefined][] = [
    ['Released', released],
    ['First released', released ? undefined : more.firstReleased?.toString()],
    ['Developer', facts.developer ?? more.developer],
    ['Publisher', facts.publisher ?? more.publisher],
    ['Genre', facts.genre ?? more.genre],
    ['Players', facts.players ? (facts.players === 1 ? '1' : `1–${facts.players}`) : undefined],
    ['Series', facts.series],
    ['US age rating', facts.rating && `ESRB ${facts.rating}`],
    ['Came out in', game.regions.join(', ')],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

/** Puts the game in a collection, or takes it out. */
function CollectionMenu({ game, onChange }: { game: GameDetails; onChange: () => void }) {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    api.collections().then(setCollections).catch(() => {});
  }, []);
  if (collections.length === 0) return null;

  const pick = async (id: number) => {
    setNote(null);
    try {
      if (game.collections.includes(id)) await api.removeFromCollection(id, [game.id]);
      else {
        const res = await api.addToCollection(id, [game.id]);
        setNote(leftOut(res, res.collection));
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
    onChange();
  };
  return (
    <>
      <select
        className="compact"
        aria-label="Collections"
        value=""
        onChange={(e) => pick(Number(e.target.value))}
      >
        <option value="" disabled>
          🎒 {game.collections.length > 0 ? `In ${game.collections.length} collection${game.collections.length === 1 ? '' : 's'}` : 'Add to collection'}
        </option>
        {collections.map((c) => (
          <option key={c.id} value={c.id}>
            {game.collections.includes(c.id) ? `✓ ${c.name} (remove)` : c.name}
          </option>
        ))}
      </select>
      {note && <span className="warn-text">{note}</span>}
    </>
  );
}

/**
 * One game: what it is, what you have, and a search for downloads. Covers the
 * list it was opened from, which stays where it was underneath.
 */
export default function GamePage({
  gameId,
  onClose,
  onToggle,
}: {
  gameId: number;
  onClose: () => void;
  onToggle: (game: Game) => Promise<void>;
}) {
  const [game, setGame] = useState<GameDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [article, setArticle] = useState<Article | null | undefined>(undefined); // undefined = looking
  const [articleError, setArticleError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLElement>(null);

  const load = () =>
    api.game(gameId).then(
      (g) => setGame(g),
      (err) => setError(err instanceof Error ? err.message : String(err)),
    );
  const findArticle = () => {
    setArticleError(null);
    setArticle(undefined);
    return api.article(gameId).then(
      (a) => setArticle(a),
      (err) => setArticleError(err instanceof Error ? err.message : String(err)),
    );
  };

  useEffect(() => {
    load();
    findArticle();
    pageRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  useEscape(onClose);

  // follow a download until it's in the library
  const active = game?.downloads.some((d) => !d.error) ?? false;
  usePoll(() => (active ? load() : Promise.resolve()), 5000, active);

  const collecting = useCollecting();
  const toggle = async () => {
    if (!game) return;
    await onToggle(game);
    load();
  };

  return (
    <div className="game-page" ref={pageRef} tabIndex={-1} role="dialog" aria-label={game?.label}>
      <div className="backdrop">
        <Shot src={`/api/artwork/${gameId}/snap`} alt="" />
      </div>
      <div className="inner">
        <button className="tbtn back" onClick={onClose}>
          ← Back
        </button>

        {error ? (
          <div className="empty">⚠ {error}</div>
        ) : !game ? (
          <div className="empty">
            <span className="spinner" /> Loading…
          </div>
        ) : (
          <>
            <div className="head">
              <div className="cover">
                <Shot src={`/api/artwork/${gameId}`} alt={`${game.label} box art`} />
              </div>
              <div className="about-game">
                <h2>{game.label}</h2>
                <p className="muted">
                  {game.systemName}
                  {game.region && ` · ${game.region} version`}
                </p>
                <div className="state">
                  {game.have ? (
                    <span className="badge green">In library</span>
                  ) : (
                    <span className="badge red">Missing</span>
                  )}
                  <button
                    className="tbtn primary"
                    onClick={() => {
                      setSearching(true);
                      requestAnimationFrame(() => searchRef.current?.scrollIntoView());
                    }}
                  >
                    🔍 Find downloads
                  </button>
                  <button className={`tbtn ${game.monitored ? 'active' : ''}`} onClick={toggle}>
                    {game.monitored ? '🔖 Wanted' : '🏷️ Add to wanted'}
                  </button>
                  {game.have === 1 &&
                    (collecting.collection ? (
                      <CollectButton gameId={game.id} name={game.label} />
                    ) : (
                      <CollectionMenu game={game} onChange={load} />
                    ))}
                </div>

                {(game.rating || (article?.critics.length ?? 0) > 0) && (
                  <div className="ratings">
                    {article?.critics.map((c) => (
                      <div key={c.site}>
                        <strong>
                          {c.score}
                          <small>/100</small>
                        </strong>
                        {c.site} critics
                      </div>
                    ))}
                    {game.rating && (
                      <div>
                        <strong>
                          <span className="stars">★</span> {game.rating.toFixed(1)}
                          <small>/5</small>
                        </strong>
                        <a href={game.ratingUrl ?? undefined} target="_blank" rel="noreferrer">
                          {game.votes?.toLocaleString()} LaunchBox{' '}
                          {game.votes === 1 ? 'player' : 'players'}
                        </a>
                      </div>
                    )}
                  </div>
                )}

                <div className="writeup">
                  {articleError ? (
                    <p className="muted">
                      {articleError}{' '}
                      <button className="tbtn" onClick={findArticle}>
                        Try again
                      </button>
                    </p>
                  ) : article === undefined ? (
                    <p className="muted">
                      <span className="spinner" /> Looking for a write-up…
                    </p>
                  ) : article === null ? (
                    <p className="muted">No write-up found for this game.</p>
                  ) : (
                    <>
                      {article.text.split('\n').map((p, i) => (
                        <p key={i}>{p}</p>
                      ))}
                      <p className="source">
                        {article.url ? (
                          <>
                            From{' '}
                            <a href={article.url} target="_blank" rel="noreferrer">
                              “{article.title}” on Wikipedia
                            </a>{' '}
                            (
                            <a
                              href="https://creativecommons.org/licenses/by-sa/4.0/"
                              target="_blank"
                              rel="noreferrer"
                            >
                              CC BY-SA
                            </a>
                            )
                          </>
                        ) : (
                          `From ${article.source}`
                        )}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="columns">
              <section className="panel">
                <h3>Details</h3>
                <dl>
                  {factRows(game, article ?? null).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                  <div>
                    <dt>Your files</dt>
                    <dd>
                      {game.files.length === 0
                        ? 'None yet'
                        : game.files.map((f) => (
                            <div key={f.path} className="mono break" title={f.path}>
                              {f.filename} <span className="muted">({formatBytes(f.size)})</span>
                            </div>
                          ))}
                    </dd>
                  </div>
                </dl>
              </section>
              <div className="shots">
                <Shot src={`/api/artwork/${gameId}/title`} alt="Title screen" />
                <Shot src={`/api/artwork/${gameId}/snap`} alt="In the game" />
              </div>
            </div>

            <section className={`panel ${searching ? 'searching' : ''}`} ref={searchRef}>
              <h3>Search and download</h3>
              {game.downloads.map((d) => (
                <div key={d.id} className="download">
                  <span className={`badge ${d.status === 'failed' ? 'red' : 'blue'}`}>{d.status}</span>
                  <span className="break">{d.title}</span>
                  {d.status === 'downloading' && <span>{Math.round(d.progress)}%</span>}
                  {d.error && <span className="error-text">{d.error}</span>}
                  <Link className="tbtn" to="/activity">
                    Activity
                  </Link>
                </div>
              ))}
              <SearchPanel
                key={String(searching)}
                gameId={gameId}
                initialQuery={game.searchQuery}
                auto={searching}
                onGrabbed={load}
              />
            </section>
          </>
        )}
      </div>
    </div>
  );
}
