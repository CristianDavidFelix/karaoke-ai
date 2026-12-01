import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Check, Loader2 } from 'lucide-react';
import { api } from '@/utils/api';
import { formatDuration } from '@/utils/format';
import { useToast } from '@/components/ui/Toaster';

interface Result {
  id: string;
  url: string;
  title: string;
  artist: string;
  rawTitle: string;
  channel: string;
  duration: number;
  thumbnail: string;
  inLibrary: { id: string; status: string } | null;
}

/** Search YouTube by name and add a result with one click. */
export function YouTubeSearch() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const search = useQuery<{ results: Result[] }>({
    queryKey: ['yt-search', q],
    queryFn: () => api.get('/api/songs/youtube/search', { params: { q } }).then((r) => r.data),
    enabled: !!q,
    staleTime: 5 * 60_000,
  });

  const add = useMutation({
    mutationFn: (r: Result) => api.post('/api/songs/youtube', { url: r.url, title: r.title, artist: r.artist }),
    onSuccess: (_d, r) => {
      setAdded((a) => ({ ...a, [r.id]: true }));
      queryClient.invalidateQueries({ queryKey: ['songs'] });
      toast.success(`Agregada: ${r.title}. Estará lista en unos minutos.`);
    },
    onError: () => toast.error('No se pudo agregar'),
  });

  return (
    <div className="mb-6">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text.trim());
        }}
      >
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Buscar en YouTube: canción y artista"
            aria-label="Buscar en YouTube"
            className="w-full bg-white/5 border border-white/10 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white font-body outline-none focus:border-brand-500/60"
          />
        </div>
        <button type="submit" className="btn-primary px-4">
          Buscar
        </button>
      </form>

      <div className="mt-3 space-y-2">
        {search.isFetching && (
          <div className="flex items-center gap-2 text-sm text-white/40 font-body py-4 justify-center">
            <Loader2 size={15} className="animate-spin" /> Buscando en YouTube…
          </div>
        )}
        {search.isError && (
          <div className="text-sm text-red-300 font-body py-3 text-center">
            YouTube no respondió. Revisa el internet.
          </div>
        )}
        {!search.isFetching &&
          search.data?.results.map((r) => {
            const done = added[r.id] || !!r.inLibrary;
            return (
              <div key={r.id} className="flex items-center gap-3 glass rounded-xl p-2">
                <img src={r.thumbnail} alt="" className="w-24 h-14 rounded-lg object-cover flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-body text-sm text-white truncate" title={r.rawTitle}>
                    {r.title}
                  </div>
                  <div className="font-body text-xs text-white/40 truncate">
                    {r.artist || r.channel}
                    {r.duration ? ` · ${formatDuration(r.duration)}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => add.mutate(r)}
                  disabled={done || add.isPending}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-body transition-all ${
                    done ? 'text-emerald-300 bg-emerald-500/10' : 'btn-primary'
                  }`}
                >
                  {done ? (
                    <>
                      <Check size={13} /> {r.inLibrary ? 'Ya la tienes' : 'Agregada'}
                    </>
                  ) : (
                    <>
                      <Plus size={13} /> Agregar
                    </>
                  )}
                </button>
              </div>
            );
          })}
      </div>
    </div>
  );
}
