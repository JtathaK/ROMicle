const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

interface Props {
  letters: { letter: string; count: number }[];
  current: string | null;
  onJump: (letter: string) => void;
}

/** Vertical A–Z strip; letters with no games in the current list are dimmed. */
export default function AlphabetBar({ letters, current, onJump }: Props) {
  const counts = new Map(letters.map((l) => [l.letter, l.count]));
  return (
    <nav className="az-bar" aria-label="Jump to letter">
      {LETTERS.map((letter) => {
        const count = counts.get(letter) ?? 0;
        const label = letter === '#' ? 'Numbers and symbols' : letter;
        return (
          <button
            key={letter}
            className={letter === current ? 'active' : ''}
            aria-current={letter === current || undefined}
            aria-label={label}
            title={`${label} — ${count} ${count === 1 ? 'game' : 'games'}`}
            disabled={count === 0}
            onClick={() => onJump(letter)}
          >
            {letter}
          </button>
        );
      })}
    </nav>
  );
}
