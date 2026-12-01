// What electron/src/preload/preload.js exposes. Absent in a plain browser
// (the Vite dev server), so every use has to allow for undefined.
interface ElectronAPI {
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  fullscreen: () => void;
  setFullscreen: (on: boolean) => void;
  onFullscreenChange: (cb: (on: boolean) => void) => () => void;
  platform: string;
}

interface Window {
  electronAPI?: ElectronAPI;
}
