import { useState, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Youtube, Upload, Link2, Music2, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/utils/api';
import { useToast } from '@/components/ui/Toaster';
import { YouTubeSearch } from '@/components/library/YouTubeSearch';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

type Mode = 'youtube' | 'upload';

interface SubmitState {
  status: 'idle' | 'submitting' | 'queued' | 'error';
  message?: string;
  /** how many of `total` have been handed to the backend queue so far */
  done?: number;
  total?: number;
}

const titleFromName = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' ');

const PIPELINE_STEPS = [
  { step: '1', label: 'Descarga / importación', desc: 'yt-dlp o archivo propio' },
  { step: '2', label: 'Separación de voz', desc: 'IA Demucs (htdemucs)' },
  { step: '3', label: 'Letra sincronizada', desc: 'LrcLib; si no la tiene, la IA (Whisper)' },
  { step: '4', label: 'Melodía de referencia', desc: 'torchcrepe analiza la voz original' },
];

export function AddSongPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [mode, setMode] = useState<Mode>('youtube');
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitle, setYtTitle] = useState('');
  const [ytArtist, setYtArtist] = useState('');
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [state, setState] = useState<SubmitState>({ status: 'idle' });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    setUploadFiles(files);
    setMode('upload');
    setUploadTitle(files.length === 1 ? titleFromName(files[0].name) : '');
  }, []);

  async function submitYoutube(e: React.FormEvent) {
    e.preventDefault();
    const urls = ytUrl
      .split(/\s+/)
      .map((u) => u.trim())
      .filter(Boolean);
    if (!urls.length) return;
    setState({ status: 'submitting', done: 0, total: urls.length });

    // One request per URL, in order. The backend processes one song at a time,
    // so this only queues them — it does not wait for any to finish.
    const failed: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      try {
        await api.post('/api/songs/youtube', {
          url: urls[i],
          // a manual title only makes sense for a single song
          title: urls.length === 1 ? ytTitle || undefined : undefined,
          artist: urls.length === 1 ? ytArtist || undefined : undefined,
        });
      } catch (err: unknown) {
        failed.push((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? urls[i]);
      }
      setState({ status: 'submitting', done: i + 1, total: urls.length });
    }
    queryClient.invalidateQueries({ queryKey: ['songs'] });

    if (failed.length === urls.length) {
      setState({ status: 'error', message: failed[0] });
      return;
    }
    setState({ status: 'queued', done: urls.length - failed.length, total: urls.length });
    toast.success(
      failed.length
        ? `${urls.length - failed.length} en cola, ${failed.length} rechazadas`
        : `${urls.length} ${urls.length > 1 ? 'canciones' : 'canción'} en cola`,
    );
    setTimeout(() => navigate('/library'), 2200);
  }

  async function submitUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFiles.length) return;
    if (uploadFiles.length === 1 && !uploadTitle) return;
    setState({ status: 'submitting', done: 0, total: uploadFiles.length });

    // Sequential: 100 files at once would saturate the upload and the disk.
    const failed: string[] = [];
    for (let i = 0; i < uploadFiles.length; i++) {
      const f = uploadFiles[i];
      try {
        const fd = new FormData();
        fd.append('file', f);
        // with several files the name is the only title we have
        fd.append('title', uploadFiles.length === 1 ? uploadTitle : titleFromName(f.name));
        if (uploadArtist) fd.append('artist', uploadArtist);
        await api.post('/api/songs/upload', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } catch (err: unknown) {
        failed.push((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? f.name);
      }
      setState({ status: 'submitting', done: i + 1, total: uploadFiles.length });
    }
    queryClient.invalidateQueries({ queryKey: ['songs'] });

    if (failed.length === uploadFiles.length) {
      setState({ status: 'error', message: failed[0] });
      return;
    }
    setState({ status: 'queued', done: uploadFiles.length - failed.length, total: uploadFiles.length });
    toast.success(
      failed.length
        ? `${uploadFiles.length - failed.length} en cola, ${failed.length} rechazadas`
        : `${uploadFiles.length} ${uploadFiles.length > 1 ? 'canciones' : 'canción'} en cola`,
    );
    setTimeout(() => navigate('/library'), 2200);
  }

  const busy = state.status === 'submitting' || state.status === 'queued';
  const ytCount = ytUrl.split(/\s+/).filter(Boolean).length;

  /** "Import (12/100)" while queueing, so a 100-song batch isn't a dead button */
  function submitLabel(idle: string, count: number): string {
    if (state.status === 'submitting' && state.total && state.total > 1) {
      return `Agregando ${state.done ?? 0}/${state.total}…`;
    }
    if (state.status === 'queued') return '¡En cola!';
    return count > 1 ? `${idle} (${count})` : idle;
  }

  return (
    <div className="h-full overflow-y-auto no-scrollbar px-6 py-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="font-display font-bold text-3xl text-white mb-1">Agregar canción</h1>
        <p className="text-white/40 text-sm font-body mb-6">
          Importa desde YouTube o sube un archivo. La IA separa la voz y prepara la letra sola.
        </p>

        {/* ── Mode tabs ───────────────────────────────────────────────── */}
        <div className="glass rounded-xl p-1 flex gap-1 mb-6">
          {(['youtube', 'upload'] as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-body font-medium transition-all ${
                mode === m ? 'bg-brand-500/20 text-brand-300' : 'text-white/40 hover:text-white/70'
              }`}
            >
              {m === 'youtube' ? <Youtube size={15} /> : <Upload size={15} />}
              {m === 'youtube' ? 'Enlace de YouTube' : 'Subir archivo'}
            </button>
          ))}
        </div>

        {/* ── Forms ───────────────────────────────────────────────────── */}
        {/* outside the link form: a form may not sit inside another */}
        {mode === 'youtube' && <YouTubeSearch />}

        <AnimatePresence mode="wait">
          {mode === 'youtube' ? (
            <motion.form
              key="yt"
              onSubmit={submitYoutube}
              className="space-y-4"
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 16 }}
              transition={{ duration: 0.2 }}
            >
              <div>
                <label className="block font-body text-xs text-white/50 mb-1.5">
                  <Link2 size={12} className="inline mr-1.5 -mt-0.5" />O pega enlaces de YouTube, uno por línea
                </label>
                <textarea
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                  rows={ytUrl.includes('\n') ? 8 : 3}
                  required
                  spellCheck={false}
                  placeholder={'https://youtube.com/watch?v=...\nhttps://youtube.com/watch?v=...'}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10
                           font-mono text-xs text-white placeholder:text-white/20 resize-y
                           focus:outline-none focus:border-brand-500/60"
                />
                {ytCount > 1 && (
                  <div className="mt-1.5 font-body text-xs text-brand-400">
                    {ytCount} enlaces: se importan uno tras otro
                  </div>
                )}
              </div>
              {ytCount <= 1 && (
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Título (opcional)"
                    placeholder="Se detecta solo"
                    value={ytTitle}
                    onChange={(e) => setYtTitle(e.target.value)}
                  />
                  <Input
                    label="Artista (opcional)"
                    placeholder="Se detecta solo"
                    value={ytArtist}
                    onChange={(e) => setYtArtist(e.target.value)}
                  />
                </div>
              )}
              <Button
                variant="primary"
                type="submit"
                loading={state.status === 'submitting'}
                disabled={busy}
                className="w-full justify-center py-3"
                icon={state.status === 'queued' ? <CheckCircle2 size={15} /> : <Youtube size={15} />}
              >
                {submitLabel('Importar de YouTube', ytCount)}
              </Button>
            </motion.form>
          ) : (
            <motion.form
              key="up"
              onSubmit={submitUpload}
              className="space-y-4"
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.2 }}
            >
              {/* Drop zone */}
              <div
                className={`relative border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all ${
                  dragOver
                    ? 'border-brand-500 bg-brand-500/10'
                    : uploadFiles.length
                      ? 'border-green-500/40 bg-green-500/5'
                      : 'border-white/10 hover:border-white/20'
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".mp3,.flac,.wav,.m4a,.aac,.ogg"
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (!files.length) return;
                    setUploadFiles(files);
                    setUploadTitle(files.length === 1 ? titleFromName(files[0].name) : '');
                  }}
                />
                {uploadFiles.length ? (
                  <div className="flex items-center justify-center gap-3">
                    <CheckCircle2 size={22} className="text-green-400 shrink-0" />
                    <div className="text-left min-w-0">
                      <div className="font-body font-medium text-white text-sm truncate">
                        {uploadFiles.length === 1
                          ? uploadFiles[0].name
                          : `${uploadFiles.length} archivos seleccionados`}
                      </div>
                      <div className="text-white/40 text-xs font-body">
                        {(uploadFiles.reduce((t, f) => t + f.size, 0) / 1024 / 1024).toFixed(1)} MB en total
                        {uploadFiles.length > 1 && ' · el título sale del nombre de cada archivo'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setUploadFiles([]);
                        setUploadTitle('');
                      }}
                      className="ml-2 text-white/30 hover:text-white/60 shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ) : (
                  <>
                    <Music2 size={32} className="text-white/20 mx-auto mb-3" />
                    <div className="text-white/50 font-body mb-1">Arrastra aquí tus archivos de audio</div>
                    <div className="text-white/25 text-xs font-body">MP3 · FLAC · WAV · M4A · varios a la vez</div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                {uploadFiles.length <= 1 && (
                  <Input
                    label="Título *"
                    placeholder="Título de la canción"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    required
                  />
                )}
                <Input
                  label="Artista (opcional)"
                  placeholder="Se aplica a todas"
                  value={uploadArtist}
                  onChange={(e) => setUploadArtist(e.target.value)}
                />
              </div>

              <Button
                variant="primary"
                type="submit"
                loading={state.status === 'submitting'}
                disabled={busy || !uploadFiles.length}
                className="w-full justify-center py-3"
                icon={state.status === 'queued' ? <CheckCircle2 size={15} /> : <Upload size={15} />}
              >
                {submitLabel('Subir y procesar', uploadFiles.length)}
              </Button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* ── Status messages ─────────────────────────────────────────── */}
        <AnimatePresence>
          {state.status === 'queued' && (
            <motion.div
              className="mt-4 p-4 rounded-xl bg-green-500/10 border border-green-500/20 flex gap-3"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <CheckCircle2 size={18} className="text-green-400 flex-shrink-0 mt-0.5" />
              <div>
                <div className="font-body font-medium text-green-300 text-sm">Procesando</div>
                <div className="text-white/40 text-xs font-body mt-0.5">
                  La separación de voz y la letra se preparan en segundo plano (2-10 min). Puedes seguir usando la app
                  mientras tanto.
                </div>
              </div>
            </motion.div>
          )}
          {state.status === 'error' && (
            <motion.div
              className="mt-4 p-4 rounded-xl bg-red-500/10 border border-red-500/20 flex gap-3"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <AlertCircle size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
              <div className="font-body text-red-300 text-sm">{state.message}</div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Pipeline info ────────────────────────────────────────────── */}
        <div className="mt-8">
          <div className="text-white/30 text-xs font-body uppercase tracking-wider mb-3">Lo que hace la IA</div>
          <div className="space-y-2">
            {PIPELINE_STEPS.map((s) => (
              <div key={s.step} className="flex items-start gap-3 p-3 glass rounded-xl">
                <div className="w-6 h-6 rounded-lg gradient-brand flex items-center justify-center text-xs font-display font-bold text-white flex-shrink-0">
                  {s.step}
                </div>
                <div>
                  <div className="font-body font-medium text-white/80 text-sm">{s.label}</div>
                  <div className="text-white/30 text-xs font-body">{s.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
