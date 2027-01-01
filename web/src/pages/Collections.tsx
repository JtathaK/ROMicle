import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, Collection } from '../api';
import CardBar from '../components/CardBar';
import CollectionForm from '../components/CollectionForm';

export default function Collections() {
  const navigate = useNavigate();
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.collections().then(setCollections, (err) => setError(String(err.message ?? err)));
  }, []);

  return (
    <>
      <div className="page-intro">
        <p className="muted">
          Pick games to take with you, up to the size of an SD card. Then share them on your network,
          copy them to a USB drive or download a ZIP.
        </p>
        <button className="tbtn primary" onClick={() => setCreating(true)}>
          + New collection
        </button>
      </div>
      {error && <p className="error-text">⚠ {error}</p>}
      {collections === null ? (
        !error && <span className="spinner" />
      ) : collections.length === 0 ? (
        <div className="empty">No collections yet. Make one for your handheld.</div>
      ) : (
        <div className="collection-grid">
          {collections.map((c) => (
            <Link key={c.id} to={`/collections/${c.id}`} className="collection-card">
              <div className="covers">
                {c.covers.map((id) => (
                  <img key={id} src={`/api/artwork/${id}`} alt="" onError={(e) => e.currentTarget.remove()} />
                ))}
              </div>
              <div className="info">
                <h2>{c.name}</h2>
                <p className="muted small">
                  {c.games.toLocaleString()} {c.games === 1 ? 'game' : 'games'}
                  {c.systems.length > 0 &&
                    ` · ${c.systems.length} ${c.systems.length === 1 ? 'system' : 'systems'}`}
                  {c.share && ' · 🌐 Shared'}
                </p>
                <CardBar collection={c} />
              </div>
            </Link>
          ))}
        </div>
      )}
      {creating && (
        <CollectionForm
          onClose={() => setCreating(false)}
          onSaved={(c) => navigate(`/collections/${c.id}`)}
        />
      )}
    </>
  );
}
