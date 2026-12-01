const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const path = require('path');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const http = require('http');

const isDev = process.argv.includes('--dev');
const BACKEND_PORT = 3001;
const AI_PORT = 8765;
const LIBRARY_DIR = path.join(os.homedir(), '.karaoke-ai', 'library');
const LOG_DIR = path.join(os.homedir(), '.karaoke-ai', 'logs');
const AI_DIR = path.join(__dirname, '../../../ai-services');

/**
 * The AI service's Python: the virtualenv scripts/setup.js creates, or the
 * system Python for installs made before setup used a virtualenv.
 */
function pythonCommand() {
  const venv =
    process.platform === 'win32'
      ? path.join(AI_DIR, '.venv', 'Scripts', 'python.exe')
      : path.join(AI_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(venv)) return { cmd: venv, isVenv: true };
  return { cmd: process.platform === 'win32' ? 'python' : 'python3', isVenv: false };
}

fs.mkdirSync(LIBRARY_DIR, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });

let mainWindow = null;
let backendProcess = null;
let aiProcess = null;
let quitting = false;

/**
 * Bring a service back when it dies on its own. Demucs running out of memory
 * mid-import used to kill Python and leave the party with no scoring until
 * someone restarted the app. A service that keeps crashing is left down after
 * a few tries, so a broken install doesn't loop forever.
 */
const restarts = { backend: [], ai: [] };
function watchForCrash(proc, name, start) {
  proc.on('exit', (code) => {
    if (quitting) return;
    const now = Date.now();
    restarts[name] = restarts[name].filter((t) => now - t < 5 * 60_000);
    if (restarts[name].length >= 3) {
      console.error(`${name} crashed 3 times in 5 minutes; not restarting it again`);
      return;
    }
    restarts[name].push(now);
    console.error(`${name} exited (code ${code}); restarting in 2 s`);
    setTimeout(() => {
      if (!quitting) start();
    }, 2000);
  });
}

// ─── Process Management ──────────────────────────────────────────────────────

/** Returns the names of the required external programs that are missing. */
function missingPrerequisites() {
  const python = pythonCommand();
  // ffmpeg takes a single dash: `ffmpeg --version` fails on ffmpeg 8.x
  const checks = [['ffmpeg', 'ffmpeg -version', 'FFmpeg']];
  // The venv's python.exe exists by construction; only a system Python needs checking
  if (!python.isVenv) checks.unshift([python.cmd, `${python.cmd} --version`, 'Python 3']);
  return checks.filter(([bin, versionCmd]) => !commandWorks(versionCmd, bin)).map(([, , label]) => label);
}

/** True when `versionCmd` runs or `bin` is on the PATH. */
function commandWorks(versionCmd, bin) {
  const onPath = process.platform === 'win32' ? 'where' : 'which';
  return [versionCmd, `${onPath} ${bin}`].some((c) => {
    try {
      execSync(c, { stdio: 'pipe' });
      return true;
    } catch {
      return false;
    }
  });
}

function startBackend() {
  const backendDir = path.join(__dirname, '../../../backend');
  const logFile = fs.createWriteStream(path.join(LOG_DIR, 'backend.log'), { flags: 'a' });

  const env = {
    ...process.env,
    BACKEND_PORT: String(BACKEND_PORT),
    AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}`,
    LIBRARY_DIR,
    // DB_DIR was missing, so the backend fell back to a relative path and used a
    // different database than the one start.sh / the library folder point at.
    DB_DIR: path.join(os.homedir(), '.karaoke-ai'),
    LOG_FILE: path.join(LOG_DIR, 'backend.log'),
    NODE_ENV: isDev ? 'development' : 'production',
  };

  const cmd = process.platform === 'win32' ? 'node.exe' : 'node';
  // Relative to cwd on purpose: shell:true does not quote arguments, so an
  // absolute path with a space in it gets split into two arguments.
  const script = isDev ? 'src/index.ts' : 'dist/index.js';

  if (isDev) {
    backendProcess = spawn('npx', ['tsx', script], {
      cwd: backendDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: true, // needed on Windows for npx/npx.cmd resolution
    });
  } else {
    backendProcess = spawn(cmd, [script], {
      cwd: backendDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
  }

  backendProcess.stdout?.pipe(logFile);
  backendProcess.stderr?.pipe(logFile);

  backendProcess.on('error', (err) => {
    console.error('Backend process error:', err);
  });
  watchForCrash(backendProcess, 'backend', startBackend);

  console.log(`Backend started (PID: ${backendProcess.pid})`);
}

function startAIService() {
  const aiDir = AI_DIR;
  const logFile = fs.createWriteStream(path.join(LOG_DIR, 'ai-service.log'), { flags: 'a' });

  const python = pythonCommand();
  const env = {
    ...process.env,
    AI_SERVICE_PORT: String(AI_PORT),
    LIBRARY_DIR,
    MODELS_DIR: path.join(os.homedir(), '.karaoke-ai', 'models'),
    TEMP_DIR: path.join(os.homedir(), '.karaoke-ai', 'temp'),
    PYTHONUNBUFFERED: '1',
  };

  aiProcess = spawn(python.cmd, ['main.py'], {
    cwd: aiDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    // A bare `python` needs a shell on Windows for PATH resolution. The venv path
    // is absolute and may contain spaces, which shell:true would split.
    shell: process.platform === 'win32' && !python.isVenv,
  });

  aiProcess.stdout?.pipe(logFile);
  aiProcess.stderr?.pipe(logFile);

  aiProcess.on('error', (err) => {
    console.error('AI service process error:', err);
  });
  watchForCrash(aiProcess, 'ai', startAIService);

  console.log(`AI Service started (PID: ${aiProcess.pid})`);
}

/** True when something already answers that endpoint with 200. */
function serviceAlreadyRunning(port, path) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path, timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForBackend(maxWait = 30000) {
  const start = Date.now();

  return new Promise((resolve, reject) => {
    function check() {
      const req = http.get(`http://127.0.0.1:${BACKEND_PORT}/api/health`, (res) => {
        if (res.statusCode === 200) resolve(true);
        else retry();
      });
      req.on('error', retry);
      req.setTimeout(1000, () => {
        req.destroy();
        retry();
      });
    }

    function retry() {
      if (Date.now() - start > maxWait) {
        reject(new Error('Backend did not start in time'));
      } else {
        setTimeout(check, 1000);
      }
    }

    check();
  });
}

// ─── Window Management ───────────────────────────────────────────────────────

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#08080f',
    frame: false,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, '../preload/preload.js'),
      webSecurity: !isDev,
    },
    show: false,
    icon: path.join(__dirname, '../../assets/icon.png'),
  });

  // Load the app. In production the UI is served by the backend over http so it
  // keeps a real origin: loading it from file:// made every /api, /media and
  // socket.io request resolve against the filesystem and fail, and 127.0.0.1 is
  // also what lets the browser grant microphone access.
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    // placeholder so the window can paint while the backend boots
    mainWindow.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<body style="background:#08080f;color:#f0f0fc;font-family:sans-serif;' +
            'display:flex;align-items:center;justify-content:center;height:100vh;margin:0">' +
            'Iniciando KaraokeAI…</body>',
        ),
    );
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Custom title bar controls
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.restore();
    else mainWindow?.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.on('window:fullscreen', () => {
    mainWindow?.setFullScreen(!mainWindow.isFullScreen());
  });
  // Settings → Pantalla completa: the whole window, not just the player
  ipcMain.on('window:set-fullscreen', (_e, on) => mainWindow?.setFullScreen(Boolean(on)));
  // the app's own title bar hides itself in fullscreen
  const sendFullscreen = () => mainWindow?.webContents.send('window:fullscreen-changed', mainWindow.isFullScreen());
  mainWindow.on('enter-full-screen', sendFullscreen);
  mainWindow.on('leave-full-screen', sendFullscreen);
  mainWindow.webContents.on('did-finish-load', sendFullscreen);

  // Open external links in browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    {
      label: 'KaraokeAI',
      submenu: [
        { label: 'Acerca de KaraokeAI', role: 'about' },
        { type: 'separator' },
        {
          label: 'Abrir carpeta de canciones',
          click: () => shell.openPath(LIBRARY_DIR),
        },
        {
          label: 'Abrir carpeta de registros',
          click: () => shell.openPath(LOG_DIR),
        },
        { type: 'separator' },
        { label: 'Salir', accelerator: 'CmdOrCtrl+Q', role: 'quit' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Recargar', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        {
          label: 'Pantalla completa',
          accelerator: 'F11',
          click: () => {
            mainWindow?.setFullScreen(!mainWindow.isFullScreen());
          },
        },
        { label: 'Herramientas de desarrollo', accelerator: 'F12', role: 'toggleDevTools' },
        { label: 'Acercar', accelerator: 'CmdOrCtrl+=', role: 'zoomIn' },
        { label: 'Alejar', accelerator: 'CmdOrCtrl+-', role: 'zoomOut' },
        { label: 'Tamaño normal', accelerator: 'CmdOrCtrl+0', role: 'resetZoom' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ─── App Lifecycle ───────────────────────────────────────────────────────────

app.whenReady().then(async () => {
  console.log('KaraokeAI starting...');

  // A run that was killed, or a crash, can leave these behind. Reuse them
  // instead of failing on a port that is already taken.
  if (await serviceAlreadyRunning(AI_PORT, '/health/')) {
    console.log('AI service already running on', AI_PORT, '- reusing it');
  } else {
    startAIService();
  }
  if (await serviceAlreadyRunning(BACKEND_PORT, '/api/health')) {
    console.log('Backend already running on', BACKEND_PORT, '- reusing it');
  } else {
    startBackend();
  }

  // Build menu
  buildMenu();

  // Create window immediately; show loading until backend is ready
  createWindow();

  // Warn, but never block: showErrorBox freezes the main process, and songs
  // that are already processed play fine without these.
  const missing = missingPrerequisites();
  if (missing.length) {
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'KaraokeAI',
      message: `Falta instalar ${missing.join(' y ')} (o no está en el PATH).`,
      detail:
        'Las canciones que ya tienes se pueden cantar, pero no se pueden ' +
        'agregar nuevas hasta instalar:\n\n' +
        '  Python 3:  https://python.org/downloads  (marca "Add python.exe to PATH")\n' +
        '  FFmpeg:    https://ffmpeg.org/download.html\n\n' +
        'Después de instalarlo, reinicia KaraokeAI.',
      buttons: ['OK'],
    });
  }

  // Wait for backend then navigate
  try {
    await waitForBackend(60_000);
    console.log('Backend ready');
    if (!isDev) await mainWindow?.loadURL(`http://127.0.0.1:${BACKEND_PORT}`);
    mainWindow?.webContents.send('backend:ready');
  } catch (err) {
    console.error('Backend startup failed:', err);
    mainWindow?.webContents.send('backend:error', String(err));
    const logPath = path.join(LOG_DIR, 'backend.log');
    mainWindow?.loadURL(
      'data:text/html;charset=utf-8,' +
        encodeURIComponent(
          '<body style="background:#08080f;color:#f0f0fc;font-family:system-ui,sans-serif;' +
            'padding:48px;line-height:1.7">' +
            '<h2 style="color:#ff6b6b;margin:0 0 12px">KaraokeAI no pudo arrancar su servidor</h2>' +
            `<p style="margin:0 0 20px">${String(err)}</p>` +
            `<p style="color:#8a8aa0;font-size:14px;margin:0">El motivo está en el registro:<br>${logPath}</p>` +
            '</body>',
        ),
    );
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    cleanup();
    app.quit();
  }
});

app.on('before-quit', cleanup);

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

/**
 * Both services are spawned through a cmd.exe wrapper on Windows (shell: true),
 * and SIGTERM kills only that wrapper: python survived every quit, kept port
 * 8765 and the GPU memory, and the next launch found the port taken.
 * taskkill /T ends the whole tree.
 */
function stopChild(proc, label) {
  if (!proc || proc.exitCode !== null) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${proc.pid} /T /F`, { stdio: 'ignore' });
    } else {
      proc.kill('SIGTERM');
    }
  } catch (err) {
    console.error(`Could not stop ${label}:`, err.message);
  }
}

function cleanup() {
  quitting = true;
  stopChild(backendProcess, 'backend');
  stopChild(aiProcess, 'AI service');
  backendProcess = null;
  aiProcess = null;
}

// Crash recovery
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception in main process:', err);
});
