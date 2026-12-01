import { useEffect, useState } from 'react';
import { Minus, Square, X, Maximize } from 'lucide-react';

/**
 * The window is frameless, and nothing drew a title bar in its place: out of
 * fullscreen there was no way to move, minimise or close it except Alt+F4.
 * This bar does that, and steps aside in fullscreen.
 */
export function TitleBar() {
  const api = window.electronAPI;
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => api?.onFullscreenChange(setFullscreen), [api]);

  if (!api || fullscreen) return null;

  const btn =
    'h-8 w-11 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors';
  return (
    <div
      className="h-8 flex items-center justify-end flex-shrink-0 select-none border-b border-white/5 bg-surface-950/60"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      onDoubleClick={api.maximize}
    >
      <div className="flex" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        <button
          className={btn}
          onClick={() => api.setFullscreen(true)}
          title="Pantalla completa (F11)"
          aria-label="Pantalla completa"
        >
          <Maximize size={13} />
        </button>
        <button className={btn} onClick={api.minimize} title="Minimizar" aria-label="Minimizar">
          <Minus size={14} />
        </button>
        <button className={btn} onClick={api.maximize} title="Maximizar" aria-label="Maximizar">
          <Square size={11} />
        </button>
        <button className={`${btn} hover:!bg-red-600`} onClick={api.close} title="Cerrar" aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
