import { useEscape } from '../hooks';
import SearchPanel from './SearchPanel';

interface Props {
  gameId: number;
  gameName: string;
  onClose: () => void;
}

export default function SearchModal({ gameId, gameName, onClose }: Props) {
  useEscape(onClose);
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
          <SearchPanel gameId={gameId} auto />
        </div>
      </div>
    </div>
  );
}
