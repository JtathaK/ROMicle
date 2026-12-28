import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, BiosSystem, Game, GameFilter, GamesResponse, System } from '../api';
import AlphabetBar from '../components/AlphabetBar';
import SearchModal from '../components/SearchModal';
import { useEscape, useHotkeys, useSlashFocus, useStored } from '../hooks';
import { biosState } from './Bios';

const PAGE_SIZE = 100;
export const TABS: [GameFilter, string][] = [
  ['have', 'Have'],
  ['missing', 'Missing'],
  ['all', 'All'],
  ['wanted', 'Wanted'],
];
type View = 'posters' | 'table';

function letterOf(name: string): string {
  const first = name.charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

function Poster({
  game,
  onToggle,
  onSearch,
}: {
  game: Game;
  onToggle: (g: Game) => void;
  onSearch: (g: Game) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <div className="poster-card" data-game={game.id}>
      <div className={`ribbon ${game.have ? 'have' : 'missing'}`} />
      <button
        className={`bookmark ${game.monitored ? 'on' : ''}`}
        title={game.monitored ? 'Unmonitor (remove from wanted)' : 'Monitor (add to wanted)'}
        onClick={() => onToggle(game)}
      >
        {game.monitored ? '🔖' : '🏷️'}
      </button>
      <button className="search-btn" title="Manual search" onClick={() => onSearch(game)}>
        🔍
      </button>
      <div className="art" onClick={() => onSearch(game)}>
        {imgFailed ? (
          <div className="placeholder">{game.label}</div>
        ) : (
          <img
            src={`/api/artwork/${game.id}`}
            alt={game.label}
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        )}
      </div>
      <div className="meta">
        <div className="title" title={game.name}>
          {game.label}
        </div>
        <div className="sub">
          {game.have ? (
            <span style={{ color: 'var(--success)' }}>In library</span>
          ) : (
            <span style={{ color: 'var(--danger)' }}>Missing</span>
          )}
          {game.region ? ` · ${game.region}` : ''}
        </div>
      </div>
    </div>
  );
}

// remount per system so nothing carries over when hopping between systems
export default function SystemDetail() {
  const { id = '' } = useParams();
  return <SystemGames key={id} id={id} />;
}

function SystemGames({ id }: { id: string }) {
  const [system, setSystem] = useState<System | null>(null);
  const [bios, setBios] = useState<BiosSystem | null>(null);
  const [regions, setRegions] = useState<string[]>([]);
  const [defaultRegion, setDefaultRegion] = useState<string | null>(null); // null until loaded

  // tab, region and search live in the URL so back/refresh/bookmarks keep them
  const [params, setParams] = useSearchParams();
  const [defaultTab] = useStored<GameFilter>('defaultTab', 'have');
  const filter =
    TABS.find(([key]) => key === params.get('show'))?.[0] ??
    TABS.find(([key]) => key === defaultTab)?.[0] ??
    'have';
  const region = params.get('region') ?? defaultRegion;
  const query = params.get('q') ?? '';
  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  const [view, setView] = useStored<View>('gameView', 'posters');
  const [posterSize, setPosterSize] = useStored('posterSize', 150);

  // a continuous run of the full list: games[0] is at position `start`
  const [games, setGames] = useState<Game[]>([]);
  const [start, setStart] = useState(0);
  const [info, setInfo] = useState<Pick<GamesResponse, 'total' | 'letters' | 'counts'> | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentLetter, setCurrentLetter] = useState<string | null>(null);

  const [searchText, setSearchText] = useState(query);
  const [searchGame, setSearchGame] = useState<Game | null>(null);
  const [unmatchedOpen, setUnmatchedOpen] = useState(false);
  const [unmatched, setUnmatched] = useState<{ id: number; filename: string }[]>([]);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const searchRef = useSlashFocus();
  useEscape(() => setUnmatchedOpen(false), unmatchedOpen);

  const pageRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const scroller = () => pageRef.current?.closest<HTMLElement>('.content') ?? null;

  useEffect(() => {
    api.systems().then((all) => setSystem(all.find((s) => s.id === id) ?? null)).catch(() => {});
    api.bios().then((all) => setBios(all.systems.find((s) => s.id === id) ?? null)).catch(() => {});
    api.regions(id).then(setRegions).catch(() => {});
    api
      .settings()
      .then((settings) => setDefaultRegion(settings.defaultRegion ?? ''))
      .catch(() => setDefaultRegion(''));
    return () => clearTimeout(searchTimer.current);
  }, [id]);

  // only the newest request may update the list
  const requestId = useRef(0);
  const busy = useRef(false);
  const fetchGames = useCallback(
    async (
      opts: { offset?: number; letter?: string; limit?: number },
      apply: (res: GamesResponse) => void,
    ) => {
      const request = ++requestId.current;
      busy.current = true;
      setLoading(true);
      setError(null);
      try {
        const res = await api.games(id, {
          filter,
          search: query,
          region: region ?? '',
          limit: PAGE_SIZE,
          ...opts,
        });
        if (request !== requestId.current) return;
        apply(res);
        setInfo(res);
      } catch (err) {
        if (request === requestId.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (request === requestId.current) {
          busy.current = false;
          setLoading(false);
        }
      }
    },
    [id, filter, query, region],
  );

  /** Show the list from the top, or from the first game of a letter. */
  const show = useCallback(
    (letter?: string) =>
      fetchGames({ letter }, (res) => {
        setGames(res.records);
        setStart(res.offset);
        scroller()?.scrollTo({ top: 0 });
      }),
    [fetchGames],
  );

  useEffect(() => {
    if (region === null) return; // wait for the default region to load
    show();
  }, [show, region]);

  // games un-bookmarked on the Wanted tab stay visible but are no longer in the server's list
  const listed = filter === 'wanted' ? games.filter((g) => g.monitored).length : games.length;
  const end = start + listed;
  const hasMore = info !== null && games.length > 0 && end < info.total;

  const loadMore = () => {
    if (busy.current || !hasMore) return;
    fetchGames({ offset: end }, (res) =>
      setGames((prev) => {
        const seen = new Set(prev.map((g) => g.id));
        return [...prev, ...res.records.filter((g) => !seen.has(g.id))];
      }),
    );
  };
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  // load the next batch shortly before the end scrolls into view; re-created after
  // each batch so a tall window keeps filling
  useEffect(() => {
    if (!hasMore || error || !endRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && loadMoreRef.current(),
      { root: scroller(), rootMargin: '800px' },
    );
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [games, hasMore, error, view]);

  // adding games above must not move the ones being looked at
  const anchor = useRef<{ id: number; top: number } | null>(null);
  const cardTop = (gameId: number) =>
    pageRef.current?.querySelector(`[data-game="${gameId}"]`)?.getBoundingClientRect().top;
  const loadEarlier = () => {
    if (busy.current || start === 0) return;
    const offset = Math.max(0, start - PAGE_SIZE);
    fetchGames({ offset, limit: start - offset }, (res) => {
      const top = games[0] && cardTop(games[0].id);
      if (top !== undefined) anchor.current = { id: games[0].id, top };
      setGames((prev) => {
        const seen = new Set(prev.map((g) => g.id));
        return [...res.records.filter((g) => !seen.has(g.id)), ...prev];
      });
      setStart(offset);
    });
  };
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const top = cardTop(anchor.current.id);
    if (top !== undefined) scroller()?.scrollBy({ top: top - anchor.current.top });
    anchor.current = null;
  }, [games]);

  // highlight the letter of the first game below the toolbar
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const items = pageRef.current?.querySelectorAll<HTMLElement>('[data-game]') ?? [];
      const bar = toolbarRef.current?.getBoundingClientRect().bottom ?? 0;
      const edge = Math.max(bar, el.getBoundingClientRect().top) + 8;
      let lo = 0;
      let hi = items.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (items[mid].getBoundingClientRect().bottom > edge) hi = mid;
        else lo = mid + 1;
      }
      const game = games[Math.min(lo, games.length - 1)];
      setCurrentLetter(game ? letterOf(game.name) : null);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', onScroll);
    };
  }, [games, view, posterSize]);

  useHotkeys((key) => {
    if (!/^[a-z#]$/i.test(key)) return;
    const letter = key.toUpperCase();
    if (info?.letters.some((l) => l.letter === letter)) show(letter);
  });

  const onSearchInput = (value: string) => {
    setSearchText(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setParam('q', value.trim() || null), 300);
  };

  const regionOptions =
    region && !regions.includes(region) ? [region, ...regions] : regions;

  const toggleMonitored = async (game: Game) => {
    const apply = (monitored: number) => {
      setGames((gs) => gs.map((g) => (g.id === game.id ? { ...g, monitored } : g)));
      const change = monitored ? 1 : -1;
      setInfo(
        (i) =>
          i && {
            ...i,
            counts: { ...i.counts, wanted: i.counts.wanted + change },
            total: filter === 'wanted' ? i.total + change : i.total,
          },
      );
    };
    const next = game.monitored ? 0 : 1;
    apply(next);
    await api.setMonitored(game.id, !!next).catch(() => apply(game.monitored));
  };

  const monitorAllMissing = async (monitored: boolean) => {
    await api.monitorMissing(id, monitored, region ?? '');
    show();
  };

  const openUnmatched = async () => {
    setUnmatched(await api.unmatched(id));
    setUnmatchedOpen(true);
  };

  return (
    <div className="system-page" ref={pageRef}>
      <div className="system-main">
        <div className="toolbar sticky" ref={toolbarRef}>
          <Link to="/" className="tbtn">
            ← Library
          </Link>
          <div className="sep" />
          <div className="tab-group">
            {TABS.map(([key, label]) => (
              <button
                key={key}
                className={`tbtn ${filter === key ? 'active' : ''}`}
                aria-pressed={filter === key}
                onClick={() => setParam('show', key)}
              >
                {label}
                {info && <span className="tab-count">{info.counts[key].toLocaleString()}</span>}
              </button>
            ))}
          </div>
          <div className="sep" />
          <select
            className="compact"
            value={filter === 'have' ? '' : region ?? ''}
            disabled={filter === 'have'}
            onChange={(e) => setParam('region', e.target.value)}
            title={
              filter === 'have'
                ? 'Your own games are always shown, whatever their region'
                : "Filter by region — 'World' releases and games you own are always included"
            }
          >
            <option value="">🌐 All regions</option>
            {regionOptions.map((r) => (
              <option key={r} value={r}>
                {r === 'Australia' ? 'Australia + Europe' : r}
              </option>
            ))}
          </select>
          <div className="sep" />
          <button
            className={`tbtn ${view === 'posters' ? 'active' : ''}`}
            onClick={() => setView('posters')}
            title="Poster view"
          >
            ▦
          </button>
          <button
            className={`tbtn ${view === 'table' ? 'active' : ''}`}
            onClick={() => setView('table')}
            title="Table view"
          >
            ☰
          </button>
          {view === 'posters' && (
            <input
              type="range"
              className="size-slider"
              min={100}
              max={280}
              step={10}
              value={posterSize}
              aria-label="Cover size"
              title="Cover size"
              onChange={(e) => setPosterSize(Number(e.target.value))}
            />
          )}
          <div className="spacer" />
          <button className="tbtn" onClick={() => monitorAllMissing(true)} title="Monitor all missing games">
            🔖 Want all missing
          </button>
          <button className="tbtn" onClick={() => monitorAllMissing(false)} title="Unmonitor all missing games">
            Clear wanted
          </button>
          {bios && biosState(bios).tone !== 'none' && (
            <Link className="tbtn" to={`/bios#${bios.id}`} title="BIOS files for this system">
              💾 BIOS: {biosState(bios).label}
            </Link>
          )}
          {system && system.unmatched > 0 && (
            <button className="tbtn" onClick={openUnmatched}>
              ❓ {system.unmatched} unmatched
            </button>
          )}
          <input
            ref={searchRef}
            type="search"
            className="search"
            placeholder="Find a game…  ( / )"
            value={searchText}
            onChange={(e) => onSearchInput(e.target.value)}
          />
        </div>

        {error && (
          <p className="error-text" style={{ marginBottom: 12 }}>
            ⚠ {error}{' '}
            <button className="tbtn" onClick={() => (games.length ? loadMore() : show())}>
              Try again
            </button>
          </p>
        )}

        {start > 0 && games.length > 0 && (
          <button className="load-earlier" onClick={loadEarlier} disabled={loading}>
            ↑ Show earlier games
          </button>
        )}

        {info === null ? (
          !error && (
            <div className="empty">
              <span className="spinner" /> Loading…
            </div>
          )
        ) : games.length === 0 ? (
          <div className="empty">
            {query ? (
              <p>No games match “{query}” here.</p>
            ) : filter === 'have' ? (
              <>
                <p>You don't have any games for this system yet.</p>
                <button className="tbtn primary" onClick={() => setParam('show', 'missing')}>
                  Browse missing games
                </button>
              </>
            ) : filter === 'wanted' ? (
              'No wanted games. Use the bookmark on missing games to add them.'
            ) : (
              'Nothing here.'
            )}
          </div>
        ) : view === 'posters' ? (
          <div
            className="poster-grid"
            style={{ '--poster-w': `${posterSize}px` } as React.CSSProperties}
          >
            {games.map((g) => (
              <Poster key={g.id} game={g} onToggle={toggleMonitored} onSearch={setSearchGame} />
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 30 }}></th>
                  <th>Title</th>
                  <th>Region</th>
                  <th>Status</th>
                  <th style={{ width: 60 }}></th>
                </tr>
              </thead>
              <tbody>
                {games.map((g) => (
                  <tr key={g.id} data-game={g.id}>
                    <td>
                      <button
                        className={`bookmark ${g.monitored ? 'on' : ''}`}
                        style={{ position: 'static' }}
                        onClick={() => toggleMonitored(g)}
                      >
                        {g.monitored ? '🔖' : '🏷️'}
                      </button>
                    </td>
                    <td title={g.name}>{g.label}</td>
                    <td className="muted">{g.region ?? '—'}</td>
                    <td>
                      {g.have ? (
                        <span className="badge green">In library</span>
                      ) : (
                        <span className="badge red">Missing</span>
                      )}
                    </td>
                    <td>
                      <button className="tbtn" title="Manual search" onClick={() => setSearchGame(g)}>
                        🔍
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div ref={endRef} className="list-end">
          {info && games.length > 0 && (loading || hasMore) && <span className="spinner" />}
          {info && games.length > PAGE_SIZE / 2 && !hasMore && !loading && (
            <button className="tbtn" onClick={() => show()}>
              ↑ Back to top
            </button>
          )}
        </div>
      </div>

      <AlphabetBar letters={info?.letters ?? []} current={currentLetter} onJump={show} />

      {searchGame && (
        <SearchModal
          gameId={searchGame.id}
          gameName={searchGame.name}
          onClose={() => setSearchGame(null)}
        />
      )}

      {unmatchedOpen && (
        <div className="modal-overlay" onClick={() => setUnmatchedOpen(false)}>
          <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
            <header>
              Unmatched files
              <button className="close" onClick={() => setUnmatchedOpen(false)}>
                ✕
              </button>
            </header>
            <div className="body">
              <p className="muted" style={{ marginBottom: 10 }}>
                These files didn't match any game in the {system?.name} database (bad dumps,
                hacks, renamed files or unusual formats).
              </p>
              {unmatched.map((u) => (
                <div key={u.id} className="mono" style={{ padding: '4px 0' }}>
                  {u.filename}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
