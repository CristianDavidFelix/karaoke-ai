import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ClipboardPaste, EyeOff, RefreshCw, Check, Users, Wand2 } from 'lucide-react';
import { PART_COLORS } from '@/components/player/LyricsDisplay';
import { suggestParts } from '@/utils/duet';

import { api } from '@/utils/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toaster';
import { formatDuration } from '@/utils/format';
import type { LyricsData, Song, PitchReference } from '@/types';

interface Candidate {
  id: number;
  track: string;
  artist: string;
  album: string;
  duration: number;
  synced: boolean;
  preview: string[];
  text: string;
}

const SOURCE_LABEL: Record<string, string> = {
  lrclib: 'LrcLib (letra publicada)',
  'lrclib-aligned': 'LrcLib, sincronizada por la IA',
  whisper: 'IA — transcrita de oído, puede tener errores',
  manual: 'Tu letra, sincronizada con la canción',
  'manual-lrc': 'Tu letra con tiempos (LRC)',
  none: 'Sin letra',
};

// Aligning plain lyrics runs Whisper over the whole vocal track.
const LONG_REQUEST = { timeout: 16 * 60_000 };

type Tab = 'search' | 'paste' | 'duet' | 'none';

/**
 * Fix a song's lyrics by hand: pick the right LrcLib version, paste the real
 * words (with or without timestamps), or sing it with no lyrics on screen.
 * The automatic lookup gets reggaeton and old recordings wrong often enough
 * that this has to be one click away.
 */
export function LyricsEditor({ song, open, onClose }: { song: Song; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('search');
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState<string | null>(null); // null = search by stored title
  const [text, setText] = useState('');

  useEffect(() => {
    if (open) {
      setQuery(`${song.title} ${song.artist}`.trim());
      setTyped(null);
    }
  }, [open, song.title, song.artist]);

  const { data: current } = useQuery<LyricsData | null>({
    queryKey: ['lyrics', song.id],
    queryFn: () =>
      api
        .get(`/api/media/lyrics/${song.id}`)
        .then((r) => r.data)
        .catch(() => null),
    enabled: open,
  });

  const search = useQuery<{ results: Candidate[] }>({
    queryKey: ['lyrics-search', song.id, typed],
    queryFn: () =>
      api.get(`/api/songs/${song.id}/lyrics/search`, { params: typed ? { q: typed } : {} }).then((r) => r.data),
    enabled: open && tab === 'search',
    staleTime: 5 * 60_000,
  });

  const save = useMutation({
    mutationFn: (body: { text: string } | { none: true }) =>
      api.put(`/api/songs/${song.id}/lyrics`, body, LONG_REQUEST).then((r) => r.data),
    onSuccess: (r: { source: string; lines: number; match_ratio: number | null }) => {
      queryClient.invalidateQueries({ queryKey: ['lyrics', song.id] });
      toast.success(
        r.source === 'none'
          ? 'Listo: esta canción se canta sin letra'
          : r.source === 'manual' && r.match_ratio !== null
            ? `Letra sincronizada (${Math.round(r.match_ratio * 100)}% de palabras reconocidas en el audio)`
            : `Letra guardada: ${r.lines} líneas`,
      );
      onClose();
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || 'No se pudo guardar la letra'),
  });

  const auto = useMutation({
    mutationFn: () => api.post(`/api/songs/${song.id}/reprocess`, { step: 'lyrics' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['song', song.id] });
      toast.info('Buscando la letra automáticamente otra vez…');
      onClose();
    },
  });

  // ── Duet parts ──────────────────────────────────────────────────────────
  const [parts, setParts] = useState<number[]>([]);
  const [names, setNames] = useState<[string, string]>(['Voz 1', 'Voz 2']);
  useEffect(() => {
    if (!current?.lines) return;
    setParts(current.lines.map((l) => l.part ?? 0));
    setNames([current.parts?.[1] ?? 'Voz 1', current.parts?.[2] ?? 'Voz 2']);
  }, [current]);
  const pitch = useQuery<PitchReference>({
    queryKey: ['pitch-ref', song.id],
    queryFn: () => api.get(`/api/media/pitch/${song.id}`).then((r) => r.data),
    enabled: open && tab === 'duet',
  });
  const saveParts = useMutation({
    mutationFn: () => api.put(`/api/songs/${song.id}/lyrics/parts`, { parts, names }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lyrics', song.id] });
      toast.success('Partes del dueto guardadas');
    },
    onError: () => toast.error('No se pudieron guardar las partes'),
  });
  function suggest() {
    if (!current?.lines || !pitch.data) return;
    const s = suggestParts(current.lines, pitch.data.frames);
    if (!s) {
      toast.info('No se distinguen dos voces por el tono (por ejemplo, dos hombres). Asígnalas a mano.');
      return;
    }
    setParts(s.map((p, i) => p ?? parts[i] ?? 0));
    toast.success('Sugerencia lista: voz grave en azul, voz aguda en rojo. Revísala y guarda.');
  }

  const busy = save.isPending || auto.isPending;

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title="Letra" maxWidth="max-w-2xl">
      <div className="text-xs font-body text-white/40 mb-4">
        Ahora:{' '}
        <span className="text-white/70">
          {SOURCE_LABEL[current?.source ?? ''] ?? (current ? current.source : 'sin letra todavía')}
        </span>
      </div>

      <div className="flex gap-2 mb-4" role="tablist">
        {(
          [
            ['search', <Search key="s" size={14} />, 'Buscar'],
            ['paste', <ClipboardPaste key="p" size={14} />, 'Pegar letra'],
            ['duet', <Users key="d" size={14} />, 'Dueto'],
            ['none', <EyeOff key="n" size={14} />, 'Sin letra'],
          ] as const
        ).map(([id, icon, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-body transition-all ${
              tab === id
                ? 'bg-brand-500/20 text-brand-300 border border-brand-500/30'
                : 'glass text-white/50 hover:text-white/80'
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {tab === 'search' && (
        <div>
          <form
            className="flex gap-2 mb-3"
            onSubmit={(e) => {
              e.preventDefault();
              setTyped(query.trim() || null);
            }}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Título y artista"
              aria-label="Buscar letra por título y artista"
              className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-body outline-none focus:border-brand-500/50"
            />
            <Button type="submit" variant="secondary" icon={<Search size={14} />}>
              Buscar
            </Button>
          </form>

          <div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2">
            {search.isFetching && (
              <div className="text-sm text-white/40 font-body py-6 text-center">Buscando en LrcLib…</div>
            )}
            {search.isError && (
              <div className="text-sm text-red-300 font-body py-6 text-center">
                LrcLib no respondió. Revisa el internet.
              </div>
            )}
            {!search.isFetching && search.data?.results.length === 0 && (
              <div className="text-sm text-white/40 font-body py-6 text-center">
                No hay resultados. Prueba otro título, o pega la letra en la pestaña de al lado.
              </div>
            )}
            {!search.isFetching &&
              search.data?.results.map((c) => {
                const diff = song.duration && c.duration ? Math.round(c.duration - song.duration) : null;
                return (
                  <div key={c.id} className="glass rounded-xl px-3 py-2.5">
                    <div className="flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="font-body text-sm text-white truncate">
                          {c.track} · <span className="text-white/50">{c.artist}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs font-body text-white/35">
                          {c.duration > 0 && (
                            <span>
                              {formatDuration(c.duration)}
                              {diff !== null && Math.abs(diff) > 1 ? ` (${diff > 0 ? '+' : ''}${diff}s)` : ''}
                            </span>
                          )}
                          <span className={c.synced ? 'text-emerald-300/80' : 'text-amber-300/80'}>
                            {c.synced ? 'con tiempos' : 'sin tiempos: la IA la sincroniza'}
                          </span>
                        </div>
                        <div className="mt-1.5 text-xs font-body text-white/45 leading-relaxed">
                          {c.preview.map((l, i) => (
                            <div key={i} className="truncate">
                              {l}
                            </div>
                          ))}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<Check size={13} />}
                        disabled={busy}
                        onClick={() => save.mutate({ text: c.text })}
                      >
                        Usar
                      </Button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {tab === 'paste' && (
        <div>
          <p className="text-xs font-body text-white/45 mb-2 leading-relaxed">
            Pega la letra tal cual (de Google, Musixmatch, Genius…), una línea por cada frase cantada. Si trae tiempos
            como <span className="font-mono">[01:23.45]</span> se usan directo; si no, la IA escucha la canción y pone
            cada palabra en su momento. Las notas como [Coro] se ignoran.
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={12}
            aria-label="Letra de la canción"
            placeholder={'Primera línea de la canción\nSegunda línea…'}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-body outline-none focus:border-brand-500/50 resize-y"
          />
          <div className="flex justify-end mt-3">
            <Button
              variant="primary"
              loading={save.isPending}
              disabled={!text.trim() || busy}
              onClick={() => save.mutate({ text })}
            >
              Guardar letra
            </Button>
          </div>
        </div>
      )}

      {tab === 'duet' && (
        <div>
          {!current?.lines?.length ? (
            <p className="text-sm font-body text-white/50">Primero la canción necesita letra.</p>
          ) : (
            <>
              <p className="text-xs font-body text-white/45 mb-3 leading-relaxed">
                Marca quién canta cada línea: en el modo cooperativo cada uno solo suma puntos en sus líneas. Truco: si
                pegas la letra con encabezados como{' '}
                <span className="font-mono">[Coro: Don Omar &amp; Romeo Santos]</span>, las partes se asignan solas.
              </p>
              <div className="grid grid-cols-2 gap-2 mb-3">
                {[0, 1].map((i) => (
                  <label key={i} className="flex items-center gap-2 text-xs font-body text-white/60">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ background: PART_COLORS[i + 1] }} />
                    <input
                      value={names[i]}
                      maxLength={40}
                      onChange={(e) => setNames((n) => (i === 0 ? [e.target.value, n[1]] : [n[0], e.target.value]))}
                      aria-label={`Nombre de la voz ${i + 1}`}
                      className="flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white outline-none focus:border-brand-500/50"
                    />
                  </label>
                ))}
              </div>
              <div className="max-h-[45vh] overflow-y-auto no-scrollbar space-y-1 mb-3">
                {current.lines.map((l, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div className="flex gap-0.5 shrink-0" role="radiogroup" aria-label={`Quién canta: ${l.text}`}>
                      {[0, 1, 2, 3].map((p) => (
                        <button
                          key={p}
                          role="radio"
                          aria-checked={parts[i] === p}
                          onClick={() => setParts((ps) => ps.map((v, j) => (j === i ? p : v)))}
                          className="w-7 h-6 rounded text-[10px] font-body font-semibold transition-all"
                          style={
                            parts[i] === p
                              ? { background: p ? PART_COLORS[p] : 'rgba(255,255,255,0.25)', color: '#fff' }
                              : { background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.35)' }
                          }
                          title={p === 0 ? 'Sin asignar (cantan los dos)' : p === 3 ? 'Los dos' : names[p - 1]}
                        >
                          {p === 0 ? '—' : p === 3 ? '1+2' : p}
                        </button>
                      ))}
                    </div>
                    <span
                      className="text-sm font-body truncate"
                      style={{ color: parts[i] ? PART_COLORS[parts[i]] : 'rgba(255,255,255,0.6)' }}
                    >
                      {l.text}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 justify-between">
                <Button variant="secondary" icon={<Wand2 size={14} />} disabled={!pitch.data} onClick={suggest}>
                  Sugerir por tono de voz
                </Button>
                <Button variant="primary" loading={saveParts.isPending} onClick={() => saveParts.mutate()}>
                  Guardar partes
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'none' && (
        <div className="space-y-4">
          <p className="text-sm font-body text-white/60 leading-relaxed">
            La canción se canta sin letra en pantalla. El puntaje no cambia: se calcula con la melodía, no con las
            palabras.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon={<EyeOff size={14} />}
              disabled={busy}
              loading={save.isPending}
              onClick={() => save.mutate({ none: true })}
            >
              Cantar sin letra
            </Button>
            <Button
              variant="secondary"
              icon={<RefreshCw size={14} />}
              disabled={busy}
              loading={auto.isPending}
              onClick={() => auto.mutate()}
            >
              Volver a buscarla automáticamente
            </Button>
          </div>
        </div>
      )}

      {save.isPending && (
        <div className="mt-4 text-xs font-body text-white/50" role="status">
          Guardando… si la letra no trae tiempos, la IA está escuchando la canción (1-3 minutos).
        </div>
      )}
      <div className="mt-4 text-[11px] font-body text-white/25">
        La letra anterior no se borra: queda guardada en la carpeta de la canción.
      </div>
    </Modal>
  );
}
