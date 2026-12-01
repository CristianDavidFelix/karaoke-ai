#!/usr/bin/env node
/**
 * KaraokeAI - first-time setup.
 *
 *   node scripts/setup.js                 full setup
 *   node scripts/setup.js --skip-python   Node only (no AI features)
 *   node scripts/setup.js --cpu           force CPU-only PyTorch
 *
 * Python packages go into ai-services/.venv, never into the global Python.
 * Set TORCH_INDEX_URL to pick a different PyTorch wheel index.
 */

const { execSync, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { venvPython } = require('./python');

const ROOT = path.resolve(__dirname, '..');
const AI_DIR = path.join(ROOT, 'ai-services');
const VENV_DIR = path.join(AI_DIR, '.venv');
const DATA_DIR = path.join(os.homedir(), '.karaoke-ai');
const DIRS = ['library', 'models', 'temp', 'logs'];

const args = new Set(process.argv.slice(2));
const SKIP_PYTHON = args.has('--skip-python');
const FORCE_CPU = args.has('--cpu');

// torchaudio 2.9 moved load()/save() to the separate torchcodec package, which
// vocal_separation/router.py does not use; keep in sync with requirements.txt.
const TORCH_SPEC = ['torch>=2.1,<2.9', 'torchaudio>=2.1,<2.9'];
const CUDA_INDEX = process.env.TORCH_INDEX_URL || 'https://download.pytorch.org/whl/cu128';

const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RED = '\x1b[31m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

const log = (msg) => console.log(`${GREEN}✔${RESET} ${msg}`);
const warn = (msg) => console.log(`${YELLOW}⚠${RESET} ${msg}`);
const err = (msg) => console.log(`${RED}✖${RESET} ${msg}`);
const info = (msg) => console.log(`${CYAN}→${RESET} ${msg}`);
const header = (msg) => console.log(`\n${BOLD}${msg}${RESET}`);

/** Runs a program without a shell, so paths with spaces stay one argument. */
function run(cmd, cmdArgs, cwd = ROOT) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd,
    stdio: 'inherit',
    // npm is npm.cmd on Windows, which needs a shell to start
    shell: process.platform === 'win32' && cmd === 'npm',
  });
  if (result.status !== 0) throw new Error(`Command failed: ${cmd} ${cmdArgs.join(' ')}`);
}

/** Returns the trimmed stdout of a command, or null if it fails. */
function output(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

const SUPPORTED_PYTHON = ['3.12', '3.11', '3.10'];

/**
 * Finds a system Python 3 and returns { cmd, version } or null, preferring a
 * supported version: PyTorch <2.9 has no wheels for Python 3.13+.
 */
function findPython() {
  const versioned = SUPPORTED_PYTHON.map((v) => (process.platform === 'win32' ? `py -${v}` : `python${v}`));
  const generic = process.platform === 'win32' ? ['python', 'python3', 'py -3'] : ['python3', 'python'];
  const found = [];
  for (const cmd of [...versioned, ...generic]) {
    const out = output(`${cmd} -c "import sys; print('%d.%d' % sys.version_info[:2])"`);
    if (!out || !/^3\.\d+$/.test(out)) continue;
    if (SUPPORTED_PYTHON.includes(out)) return { cmd, version: out };
    found.push({ cmd, version: out });
  }
  return found[0] || null;
}

function hasNvidiaGpu() {
  return output('nvidia-smi -L') !== null;
}

function writeEnvFiles() {
  header('Writing configuration files...');

  const backendEnv = [
    'BACKEND_PORT=3001',
    'AI_SERVICE_PORT=8765',
    'AI_SERVICE_URL=http://127.0.0.1:8765',
    `LIBRARY_DIR=${path.join(DATA_DIR, 'library')}`,
    `DB_DIR=${DATA_DIR}`,
    `LOG_FILE=${path.join(DATA_DIR, 'logs', 'backend.log')}`,
    'LOG_LEVEL=info',
    'NODE_ENV=production',
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, 'backend', '.env'), backendEnv + '\n');
  log('backend/.env written');

  const aiEnv = [
    'AI_SERVICE_PORT=8765',
    `LIBRARY_DIR=${path.join(DATA_DIR, 'library')}`,
    `MODELS_DIR=${path.join(DATA_DIR, 'models')}`,
    `TEMP_DIR=${path.join(DATA_DIR, 'temp')}`,
    'WHISPER_MODEL=base',
    'DEMUCS_MODEL=htdemucs',
  ].join('\n');
  fs.writeFileSync(path.join(AI_DIR, '.env'), aiEnv + '\n');
  log('ai-services/.env written');
}

function setupPython(python) {
  header('Setting up the Python AI service...');

  if (!SUPPORTED_PYTHON.includes(python.version)) {
    warn(`Python ${python.version} found, but KaraokeAI needs Python 3.10–3.12 (PyTorch has no wheels for it yet).`);
  }

  const vpy = venvPython(AI_DIR);
  if (fs.existsSync(vpy)) {
    const venvVersion = output(`"${vpy}" -c "import sys; print('%d.%d' % sys.version_info[:2])"`);
    log(`Reusing virtual environment ${path.relative(ROOT, VENV_DIR)} (Python ${venvVersion})`);
    if (!SUPPORTED_PYTHON.includes(venvVersion)) {
      warn(`Delete ${VENV_DIR} and run setup again to rebuild it with Python 3.10–3.12.`);
    }
  } else {
    info(`Creating virtual environment with Python ${python.version}...`);
    const [exe, ...pre] = python.cmd.split(' ');
    run(exe, [...pre, '-m', 'venv', VENV_DIR]);
    log(`Created ${path.relative(ROOT, VENV_DIR)}`);
  }

  run(vpy, ['-m', 'pip', 'install', '--upgrade', 'pip']);

  const useCuda = !FORCE_CPU && hasNvidiaGpu();
  warn('Downloading PyTorch and the AI libraries. This can take 5–15 minutes.');
  if (useCuda) {
    info(`NVIDIA GPU detected: installing CUDA PyTorch from ${CUDA_INDEX}`);
    run(vpy, ['-m', 'pip', 'install', ...TORCH_SPEC, '--index-url', CUDA_INDEX]);
  } else {
    info(FORCE_CPU ? 'Installing CPU-only PyTorch (--cpu).' : 'No NVIDIA GPU detected: installing CPU-only PyTorch.');
    if (process.platform === 'linux') {
      run(vpy, ['-m', 'pip', 'install', ...TORCH_SPEC, '--index-url', 'https://download.pytorch.org/whl/cpu']);
    } else {
      run(vpy, ['-m', 'pip', 'install', ...TORCH_SPEC]);
    }
  }

  run(vpy, ['-m', 'pip', 'install', '-r', 'requirements.txt'], AI_DIR);

  const check = spawnSync(
    vpy,
    ['-c', 'import torch; print(torch.__version__, "CUDA" if torch.cuda.is_available() else "CPU")'],
    {
      encoding: 'utf8',
    },
  );
  if (check.status === 0) log(`PyTorch ${check.stdout.trim()}`);
  log('Python AI dependencies installed');
  info('Demucs and Whisper models download on first use into ' + path.join(DATA_DIR, 'models'));
}

async function main() {
  console.log(`\n${BOLD}${CYAN}🎤 KaraokeAI Setup${RESET}\n`);

  // ── Prerequisites ───────────────────────────────────────────────────────
  header('Checking prerequisites...');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 18) {
    err(`Node.js ${process.versions.node} is too old; install Node 18 or newer from https://nodejs.org`);
    process.exit(1);
  }
  log(`Node.js ${process.versions.node}`);

  const python = SKIP_PYTHON ? null : findPython();
  if (SKIP_PYTHON)
    warn('Skipping Python (--skip-python): vocal separation, lyric sync and scoring will be unavailable.');
  else if (python) log(`Python ${python.version} (${python.cmd})`);
  else warn('Python 3 not found. Install it from https://python.org and run setup again for the AI features.');

  // ffmpeg takes a single dash: `ffmpeg --version` fails on ffmpeg 8.x
  if (output('ffmpeg -version')) log('FFmpeg');
  else warn('FFmpeg not found. Install it from https://ffmpeg.org; it is required for audio processing.');

  // ── Data directories ────────────────────────────────────────────────────
  header('Creating data directories...');
  for (const dir of DIRS) fs.mkdirSync(path.join(DATA_DIR, dir), { recursive: true });
  log(`Data directory: ${DATA_DIR}`);

  // ── Node dependencies (one install covers every workspace) ──────────────
  header('Installing Node.js dependencies...');
  run('npm', ['install']);
  log('Node.js dependencies installed (root, backend, frontend, electron)');

  writeEnvFiles();

  // ── Python dependencies ─────────────────────────────────────────────────
  let pythonOk = false;
  if (python) {
    try {
      setupPython(python);
      pythonOk = true;
    } catch (e) {
      err(`Python setup failed: ${e.message}`);
      warn('Fix the error above and run `node scripts/setup.js` again; it reuses what is already installed.');
    }
  }

  console.log(`
${BOLD}${pythonOk ? GREEN + '✅ Setup complete!' : YELLOW + '⚠ Setup finished without the AI service.'}${RESET}

${BOLD}Run the app:${RESET}
  npm start            build, then open the Electron app (starts backend + AI service)
  npm run dev          development: Vite + Electron (Electron starts backend + AI service)

${BOLD}Run a service on its own:${RESET}
  npm run dev:backend  Node.js API    (port 3001)
  npm run dev:ai       Python AI      (port 8765)
  npm run dev:frontend React frontend (port 5173)

${BOLD}Data and logs:${RESET} ${DATA_DIR}
`);
}

main().catch((e) => {
  err(`Setup failed: ${e.message}`);
  process.exit(1);
});
