import { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { Grid3X3, List, Heart, Clock, TrendingUp, Mic2, Plus, AlertTriangle } from 'lucide-react';

import { useLibrary, useLibraryStats } from '@/hooks/useLibrary';
import { SongCard } from '@/components/library/SongCard';
import { SongListItem } from '@/components/library/SongListItem';
import { SearchBar } from '@/components/library/SearchBar';
import { GenreChips } from '@/components/library/GenreChips';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';

type ViewMode = 'grid' | 'list';
type FilterTab = 'all' | 'favorites' | 'recent' | 'trending';

const FILTER_TABS = [
  { id: 'all', label: 'Todas', icon: Grid3X3 },
  { id: 'favorites', label: 'Favoritas', icon: Heart },
  { id: 'recent', label: 'Recientes', icon: Clock },
  { id: 'trending', label: 'Más cantadas', icon: TrendingUp },
] as const;

const stagger = { animate: { transition: { staggerChildren: 0.035 } } };
const card = { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0, transition: { duration: 0.28 } } };

export function LibraryPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [view, setView] = useState<ViewMode>('grid');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [selectedGenre, setSelectedGenre] = useState('');

  const { data: stats } = useLibraryStats();

  const filters = useMemo(
    () => ({
      q: search || undefined,
      favorite: filterTab === 'favorites' ? true : undefined,
      genre: selectedGenre || undefined,
      sort: filterTab === 'trending' ? 'play_count' : 'created_at',
      order: 'DESC' as const,
    }),
    [search, filterTab, selectedGenre],
  );

  const { ready, pending, failed, isLoading } = useLibrary(filters);

  // For "recent" tab we use stats directly
  const displaySongs = useMemo(() => {
    if (filterTab === 'recent') return stats?.recentlyPlayed ?? [];
    if (filterTab === 'trending') return stats?.mostPlayed ?? [];
    return ready;
  }, [filterTab, ready, stats]);

  const genres = useMemo(() => (stats?.genres ?? []).map((g) => g.genre).filter(Boolean), [stats]);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* ── Header ───────────────────────────────────────────────────── */}
      <div className="px-6 pt-6 pb-3 flex-shrink-0 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display font-bold text-3xl text-white">Biblioteca</h1>
            <p className="text-white/40 text-sm font-body mt-0.5">
              {stats?.ready ?? 0} listas para cantar · {stats?.total ?? 0} en total
            </p>
          </div>

          {/* View toggle */}
          <div className="flex items-center gap-2">
            <div className="glass rounded-lg p-1 flex gap-0.5">
              {(['grid', 'list'] as ViewMode[]).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`p-1.5 rounded-md transition-all ${
                    view === v ? 'bg-white/10 text-white' : 'text-white/30 hover:text-white/60'
                  }`}
                >
                  {v === 'grid' ? <Grid3X3 size={15} /> : <List size={15} />}
                </button>
              ))}
            </div>

            <Button variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => navigate('/add')}>
              Agregar canción
            </Button>
          </div>
        </div>

        {/* Search */}
        <SearchBar value={search} onChange={setSearch} />

        {/* Filter tabs */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {FILTER_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setFilterTab(tab.id as FilterTab)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body font-medium whitespace-nowrap transition-all flex-shrink-0 ${
                  active
                    ? 'bg-brand-500/20 text-brand-300 border border-brand-500/30'
                    : 'glass text-white/40 hover:text-white/70'
                }`}
              >
                <Icon size={12} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Genre chips */}
        <GenreChips genres={genres} selected={selectedGenre} onSelect={setSelectedGenre} />
      </div>

      {/* ── Content ──────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto no-scrollbar px-6 pb-4 space-y-6">
        {/* Failed imports — click one to retry it */}
        {failed.length > 0 && (
          <div>
            <SectionHeader title="Con error" icon={<AlertTriangle size={14} />} count={failed.length} />
            <div className="mt-3 space-y-2">
              {failed.map((song) => (
                <motion.div key={song.id} layout>
                  <SongListItem song={song} showStatus />
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* Processing songs */}
        {pending.length > 0 && (
          <div>
            <SectionHeader title="Procesando" icon={<Mic2 size={14} />} count={pending.length} />
            <div className="mt-3 space-y-2">
              {pending.map((song) => (
                <motion.div key={song.id} layout>
                  <SongListItem song={song} showStatus />
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* Main grid / list */}
        {isLoading ? (
          <LoadingSkeleton view={view} />
        ) : displaySongs.length === 0 ? (
          <EmptyState
            icon={<Mic2 size={28} />}
            title={search ? 'No se encontraron canciones' : 'Tu biblioteca está vacía'}
            description={
              search
                ? `Nada para "${search}". Prueba con otra búsqueda.`
                : 'Agrega canciones desde YouTube o sube archivos de audio para empezar.'
            }
            action={
              !search ? (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => navigate('/add')}>
                  Agregar mi primera canción
                </Button>
              ) : undefined
            }
          />
        ) : view === 'grid' ? (
          <motion.div
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4"
            variants={stagger}
            initial="initial"
            animate="animate"
          >
            {displaySongs.map((song) => (
              <motion.div key={song.id} variants={card}>
                <SongCard song={song} onClick={() => navigate(`/song/${song.id}`)} />
              </motion.div>
            ))}
          </motion.div>
        ) : (
          <motion.div className="space-y-1" variants={stagger} initial="initial" animate="animate">
            {displaySongs.map((song) => (
              <motion.div key={song.id} variants={card}>
                <SongListItem song={song} onClick={() => navigate(`/song/${song.id}`)} />
              </motion.div>
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}

function LoadingSkeleton({ view }: { view: ViewMode }) {
  if (view === 'grid') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        {Array.from({ length: 18 }).map((_, i) => (
          <div key={i} className="aspect-square rounded-2xl bg-white/5 animate-pulse" />
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
      ))}
    </div>
  );
}
