import { motion } from 'framer-motion';

interface GenreChipsProps {
  genres: string[];
  selected: string;
  onSelect: (genre: string) => void;
}

const GENRE_COLORS: Record<string, string> = {
  Pop: '#ff3d9a',
  Rock: '#ff6b35',
  Hip_Hop: '#b845ff',
  'R&B': '#00d4ff',
  Electronic: '#00ff88',
  Jazz: '#ffcc00',
  Classical: '#c0c0c0',
  Latin: '#ff8c00',
  Folk: '#8bc34a',
  Country: '#cd7f32',
};

export function GenreChips({ genres, selected, onSelect }: GenreChipsProps) {
  if (!genres.length) return null;

  return (
    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
      {genres.map((genre) => {
        const active = selected === genre;
        const color = GENRE_COLORS[genre] || '#5f8bff';
        return (
          <motion.button
            key={genre}
            onClick={() => onSelect(active ? '' : genre)}
            className="flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-body font-medium transition-all whitespace-nowrap"
            style={
              active
                ? { background: `${color}25`, color, border: `1px solid ${color}50` }
                : {
                    background: 'rgba(255,255,255,0.05)',
                    color: 'rgba(255,255,255,0.4)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }
            }
            whileTap={{ scale: 0.94 }}
          >
            {genre}
          </motion.button>
        );
      })}
    </div>
  );
}
