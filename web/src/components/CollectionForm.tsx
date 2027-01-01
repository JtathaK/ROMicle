import { FormEvent, useState } from 'react';
import { api, Collection, formatCard } from '../api';
import { useEscape } from '../hooks';

const GB = 1e9;
const SIZES = [16, 32, 64, 128, 256, 512, 1000, 2000].map((n) => n * GB);

/** Makes a collection, or changes the name and size of one. */
export default function CollectionForm({
  collection,
  onClose,
  onSaved,
}: {
  collection?: Collection;
  onClose: () => void;
  onSaved: (c: Collection) => void;
}) {
  const [name, setName] = useState(collection?.name ?? '');
  const current = collection ? collection.cardBytes : 128 * GB;
  const [size, setSize] = useState(
    current === null ? 'none' : SIZES.includes(current) ? String(current) : 'custom',
  );
  const [custom, setCustom] = useState(current === null ? '' : String(current / GB));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEscape(onClose);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const cardBytes =
      size === 'none' ? null : size === 'custom' ? Math.round(Number(custom) * GB) : Number(size);
    setError(null);
    if (cardBytes !== null && !(cardBytes > 0)) return setError('Enter a size in GB');
    setSaving(true);
    try {
      onSaved(
        collection
          ? await api.updateCollection(collection.id, { name, cardBytes })
          : await api.createCollection(name, cardBytes),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <form className="modal narrow" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header>
          {collection ? 'Name and size' : 'New collection'}
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="body">
          <div className="form-row">
            <label htmlFor="collection-name">Name</label>
            <input
              id="collection-name"
              autoFocus
              maxLength={80}
              placeholder="e.g. Steam Deck"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label htmlFor="collection-size">SD card size</label>
            <div style={{ flex: 1 }}>
              <select id="collection-size" value={size} onChange={(e) => setSize(e.target.value)}>
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {formatCard(s)}
                  </option>
                ))}
                <option value="custom">Another size…</option>
                <option value="none">No limit</option>
              </select>
              {size === 'custom' && (
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  style={{ marginTop: 8 }}
                  placeholder="Size in GB"
                  aria-label="Size in GB"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                />
              )}
              <div className="hint">
                Using only part of a card? Choose “Another size” and enter the space you have.
              </div>
            </div>
          </div>
          {error && <p className="error-text">{error}</p>}
        </div>
        <footer>
          <button type="button" className="tbtn" onClick={onClose}>
            Cancel
          </button>
          <button className="tbtn primary" disabled={saving || !name.trim()}>
            {collection ? 'Save' : 'Create'}
          </button>
        </footer>
      </form>
    </div>
  );
}
