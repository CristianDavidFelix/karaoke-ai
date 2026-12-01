import { useEffect, useRef } from 'react';

export interface KeyboardShortcut {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  handler: (e: KeyboardEvent) => void;
  description?: string;
}

/**
 * Register global keyboard shortcuts.
 */
export function useKeyboard(shortcuts: KeyboardShortcut[], enabled = true) {
  // Callers build this array inline, so it is a brand-new value on every render.
  // Reading it through a ref registers the listener once instead of tearing it
  // down and rebuilding it 60 times a second while the player is running.
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(e: KeyboardEvent) {
      // Don't fire shortcuts when typing in inputs
      const tag = (e.target as HTMLElement)?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

      for (const shortcut of shortcutsRef.current) {
        const keyMatch = e.key.toLowerCase() === shortcut.key.toLowerCase();
        const ctrlMatch = !shortcut.ctrl || e.ctrlKey || e.metaKey;
        const shiftMatch = !shortcut.shift || e.shiftKey;
        const altMatch = !shortcut.alt || e.altKey;

        if (keyMatch && ctrlMatch && shiftMatch && altMatch) {
          e.preventDefault();
          shortcut.handler(e);
          break;
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}

/**
 * Player-specific shortcuts (space = play/pause, arrows = seek).
 */
export function usePlayerKeyboard(handlers: {
  togglePlay?: () => void;
  seekBack?: () => void;
  seekForward?: () => void;
  toggleMic?: () => void;
  toggleFullscreen?: () => void;
  volumeUp?: () => void;
  volumeDown?: () => void;
}) {
  const shortcuts: KeyboardShortcut[] = [
    { key: ' ', handler: () => handlers.togglePlay?.(), description: 'Play / Pause' },
    { key: 'ArrowLeft', handler: () => handlers.seekBack?.(), description: 'Seek -5s' },
    { key: 'ArrowRight', handler: () => handlers.seekForward?.(), description: 'Seek +5s' },
    { key: 'm', handler: () => handlers.toggleMic?.(), description: 'Toggle mic' },
    { key: 'f', handler: () => handlers.toggleFullscreen?.(), description: 'Fullscreen' },
    { key: 'ArrowUp', handler: () => handlers.volumeUp?.(), description: 'Volume +' },
    { key: 'ArrowDown', handler: () => handlers.volumeDown?.(), description: 'Volume -' },
  ];
  useKeyboard(shortcuts);
}
