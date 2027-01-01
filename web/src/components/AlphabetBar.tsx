const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

interface Props {
  letters: { letter: string; count: number }[];
  current: string | null;
  /** the list is in order of year, so offer those instead */
  years?: boolean;
  onJump: (letter: string) => void;
}

/** Vertical A–Z (or year) strip; letters with no games in the current list are dimmed. */
export default function AlphabetBar({ letters, current, years, onJump }: Props) {
  const counts = new Map(letters.map((l) => [l.letter, l.count]));
  return (
    <nav
      className={`az-bar ${years ? 'years' : ''}`}
      aria-label={years ? 'Jump to year' : 'Jump to letter'}
    >
      {(years ? letters.map((l) => l.letter) : LETTERS).map((letter) => {
        const count = counts.get(letter) ?? 0;
        const label =
          letter === '#' ? 'Numbers and symbols' : letter === '?' ? 'Year unknown' : letter;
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
