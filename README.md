# KaraokeAI

**Turn the songs you import into karaoke tracks, on your own computer.** It removes the vocals, syncs the lyrics word by word (with an editor for when it gets them wrong), and scores your singing live. The AI processing runs locally, so there's no cloud service, account, or subscription.

[Español](README.es.md)

![Electron](https://img.shields.io/badge/Electron-28-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.10–3.12-3776AB?logo=python&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-green)

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="A line of lyrics filling in yellow word by word while the live score and note highway update" width="800">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/player.png" alt="Player: word-by-word lyric wipe, note highway with the sung pitch, live score"></td>
    <td width="50%"><img src="docs/screenshots/score.png" alt="Score screen: grade A, 76%, with effort, melody and pitch breakdown"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/library.png" alt="Song library with title-card covers"></td>
    <td align="center"><img src="docs/screenshots/remote.png" alt="Phone remote in a mobile browser" width="240"></td>
  </tr>
</table>

<sub>Screenshots use a demo library made for this README: invented song titles, original lyrics and synthetic audio, so no copyrighted music is shown. The score comes from the real scorer, fed a synthetic voice that drifts off some notes and skips a few words.</sub>

---

## What it does

KaraokeAI is a desktop app for a karaoke night at home. Import a song from a file or a YouTube link, and a local AI pipeline turns it into a playable karaoke track:

1. **Vocal separation.** [Demucs](https://github.com/facebookresearch/demucs) (`htdemucs`) splits the song into a vocal stem and an instrumental stem. You sing over the instrumental.
2. **Lyric sync.** The app first looks the song up on [LrcLib](https://lrclib.net). If it finds synced lyrics, it uses them as they are. If it finds only plain text, [Whisper](https://github.com/openai/whisper) listens to the separated vocals and times each word. If LrcLib has nothing, Whisper transcribes the song. You can also paste your own lyrics, with or without timestamps, and keep every word exactly as you wrote it.
3. **Melody reference.** [torchcrepe](https://github.com/maxrivera/torchcrepe) extracts the sung melody from the vocal stem. If it isn't available, the app falls back to librosa's `pyin`.
4. **Live scoring.** While you sing, the microphone audio streams over a WebSocket to the local Python service, which compares your pitch with the reference several times a second.

### Features

- **Vocal removal** for any song you import (MP3, FLAC, WAV, M4A, or a YouTube URL via yt-dlp)
- **Word-level synced lyrics** from LrcLib + Whisper, with an editor for fixing them by hand
- **Pitch-based scoring** with a note highway, combo counter, and S–F grades
- **Phone as a remote:** scan a QR code and guests can search the library and queue songs from their phone's browser on the same Wi-Fi, with no app to install
- **Party queue, profiles, and a leaderboard** that averages each singer's best take per song
- **Duets** with two microphones, in cooperative mode (each singer has their own lines) or versus mode
- **Key change** (−4 to +4 semitones) for the backing track; scoring follows the new key
- **Sound check** that measures the speaker-to-microphone delay, so Bluetooth speakers don't hurt the score
- **Daily database backups** (7 days kept)

---

## Architecture

```mermaid
flowchart LR
    subgraph Desktop["Electron 28 (main process)"]
        UI["React 18 + TypeScript UI<br/>(Vite build)"]
    end

    Phone["Phone browser<br/>(remote via QR)"]

    subgraph Node["Node.js API · Express"]
        API["REST API<br/>library, queue, profiles"]
        WS["Socket.IO<br/>playback & queue events"]
        Q["Processing queue"]
        DB[("SQLite<br/>better-sqlite3")]
    end

    subgraph Py["Python AI service · FastAPI"]
        SEP["Demucs<br/>vocal separation"]
        LYR["Whisper + LrcLib<br/>lyric sync"]
        PITCH["torchcrepe / YIN<br/>melody & live scoring"]
        DL["yt-dlp + FFmpeg<br/>import"]
    end

    FS[("~/.karaoke-ai<br/>audio, stems, lyrics")]

    Desktop -- spawns --> Node
    Desktop -- spawns --> Py
    UI -- HTTP --> API
    UI <-- Socket.IO --> WS
    Phone <-- Socket.IO --> WS
    UI -- "WebSocket (mic audio)" --> PITCH
    API --> DB
    Q -- HTTP jobs --> SEP & LYR & PITCH & DL
    Py --> FS
    API --> FS
```

- **Electron** starts the Node API and the Python service as child processes, restarts them if they crash, and checks for Python and FFmpeg at startup.
- **The Node API** owns the library, queue, profiles, and scores in SQLite. It serves the compiled UI and the phone remote, and sends long AI jobs to the Python service through a processing queue.
- **The Python service** (FastAPI) does everything that needs a model: separation, transcription and alignment, melody extraction, and live pitch detection.
- **Socket.IO** keeps the TV screen and every connected phone in sync: what's playing, the queue, and remote commands.

### Repository layout

```
karaoke-ai/
├── electron/       Electron main + preload (starts and watches the services)
├── frontend/       React + TypeScript + Tailwind UI (built into electron/renderer)
├── backend/        Express API, Socket.IO, SQLite, processing queue, phone remote page
├── ai-services/    FastAPI: vocal_separation, lyrics_sync, pitch_detection, downloader
└── scripts/        setup.js (first-time install), run-ai.js
```

---

## Tech stack

| Layer | Technology |
|---|---|
| Desktop shell | Electron 28 |
| UI | React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Zustand, TanStack Query |
| API | Node.js, Express, Socket.IO, Zod |
| Database | SQLite (better-sqlite3) |
| AI service | Python, FastAPI, Uvicorn |
| Vocal separation | Demucs (`htdemucs`) on PyTorch |
| Lyrics | LrcLib API + OpenAI Whisper (local) |
| Pitch | torchcrepe (reference melody), librosa YIN (live) |
| Media | FFmpeg, yt-dlp, Web Audio API |

---

## Requirements

| | |
|---|---|
| **OS** | Windows 10/11 (main target). macOS and Linux via `start.sh`, less tested. |
| **Node.js** | 18 or newer (developed on 20) |
| **Python** | 3.10, 3.11 or 3.12. PyTorch <2.9 has no wheels for 3.13+. |
| **FFmpeg** | On your `PATH` |
| **GPU** | Optional. With an NVIDIA GPU, setup installs CUDA PyTorch and separation runs much faster. Without one, everything still works on the CPU, just slower. |
| **Disk** | A few GB for PyTorch and the models, plus space for your library. Every song keeps its original audio and two stems. |

## Installation

```bash
git clone https://github.com/CristianDavidFelix/karaoke-ai.git
cd karaoke-ai
node scripts/setup.js
```

`setup.js`:

1. Checks Node, Python, and FFmpeg.
2. Creates the data folder in `~/.karaoke-ai/`.
3. Runs `npm install` once for every workspace.
4. Writes `backend/.env` and `ai-services/.env`. Templates are in the `.env.example` files.
5. Creates a virtual environment in `ai-services/.venv` and installs PyTorch, with CUDA when it finds an NVIDIA GPU, plus the AI dependencies. This step takes several minutes.

Options:

```bash
node scripts/setup.js --cpu           # force CPU-only PyTorch
node scripts/setup.js --skip-python   # Node only; no AI features
TORCH_INDEX_URL=https://download.pytorch.org/whl/cu126 node scripts/setup.js   # another CUDA build
```

Demucs and Whisper models download automatically the first time a song is processed.

## Running

```bash
npm start          # build, then open the desktop app (it starts the API and AI service)
npm run dev        # development: Vite dev server + Electron
```

On Windows you can also double-click `start.bat`. It runs setup the first time, then builds and opens the app.

To run one service on its own:

```bash
npm run dev:backend    # Node API      → http://localhost:3001
npm run dev:ai         # Python AI     → http://localhost:8765  (API docs at /docs)
npm run dev:frontend   # React UI      → http://localhost:5173
```

Your data (library, SQLite database, logs, model cache, and backups) lives in `~/.karaoke-ai/`, outside the repository.

---

## Technical decisions

### Why the processing runs locally
- **Privacy:** your microphone audio and your music files stay on your machine. Lyric lookups send the song title and artist to LrcLib; the full list of what uses the network is below.
- **Cost:** vocal separation and transcription are heavy jobs. Doing them per song on a cloud GPU would mean running a server and paying for it, which makes no sense for a home app.
- **Latency:** live scoring compares your voice with the melody several times a second. A local WebSocket keeps that delay low and predictable.
- **It works offline** once a song is processed.

Only three things use the network: the optional LrcLib lookup (it sends the song title and artist), yt-dlp imports, and the one-time model downloads.

### Why Demucs and Whisper
- **Demucs `htdemucs`** is an open-source source-separation model that produces a clean instrumental from an ordinary mixed track. It runs on PyTorch, on a GPU or the CPU.
- **Whisper** gives word-level timestamps and handles Spanish and English. The app uses it in two ways: to *align* known lyrics, where only the timing comes from the model and the words stay as they are, and to *transcribe* when no lyrics exist. Aligning is preferred because transcription mishears words, especially with autotune or two voices at once.
- **LrcLib first:** community-synced lyrics are usually more accurate than any transcription, so the AI is the fallback, not the default.

### How the score is calculated
The scorer is in `ai-services/pitch_detection/router.py`. It combines three measurements:

- **Effort (Entrega):** the share of the song's sung moments in which you actually produced a note. About 75% coverage counts as full effort, because breaths and consonants have no pitch to detect.
- **Pitch (Afinación):** how close each note is to the reference. A note within ±0.5 semitones gets full credit, and the credit fades to zero at 2.5 semitones. Pitch is judged *in your own key*: a running median follows a constant offset of up to ±3 semitones, so a singer who is consistently a tone low isn't punished.
- **Contour (Melodía):** whether your voice rises and falls with the tune, measured as the correlation between the sung and written pitch *movements* over about 1.5 s. A monotone talker scores close to zero, and octave jumps from the detector don't matter.

```
quality  = 0.65 · pitch + 0.35 · contour
accuracy = min(1, effort / 0.75) · (0.15 + 0.85 · quality)
```

Effort *multiplies* the quality instead of adding to it, so singing ten perfect seconds and then stopping doesn't beat singing the whole song imperfectly. The grade comes from the accuracy: S ≥ 85%, A ≥ 72%, B ≥ 58%, C ≥ 45%, D ≥ 30%, F below that. A take where more than 15% of the sung part was skipped is shown but kept out of the ranking.

Live pitch detection uses librosa's YIN on each microphone chunk, because `pyin` was too slow to keep up in real time. The reference melody is computed once per song with torchcrepe.

---

## Limitations

- **It runs from source; there's no installer.** The AI stack is several GB and tied to the machine's CUDA version, so it isn't bundled into an `.exe`.
- **Windows is the main target.** macOS and Linux should work with `start.sh` but have been tested much less.
- **Processing a song takes minutes,** especially on the CPU. Separation is the slow step.
- **Lyrics can be wrong** when LrcLib doesn't have the song and Whisper mishears it, for example with reggaeton, heavy autotune, or overlapping voices. The lyric editor exists for that.
- **The score is an approximation.** It's designed to be fair and fun for amateurs at a party, not a vocal-training tool. Background music leaking into the mic and cheap microphones affect it.
- **yt-dlp depends on YouTube,** which changes often, so imports can break until yt-dlp is updated.

## Roadmap

- [ ] Automated tests in CI for the scorer and lyric alignment (the existing checks are being moved into the repo)
- [ ] Packaged builds with an installer that downloads the Python environment on first run
- [ ] Test and document macOS and Linux setup
- [ ] A lighter, CPU-friendly separation model option for low-end machines
- [ ] English UI (the interface is currently in Spanish)

---

## Legal notice

KaraokeAI doesn't include or distribute any music, lyrics, or video. **You are responsible for the content you import** and for having the right to use it. Importing from YouTube uses [yt-dlp](https://github.com/yt-dlp/yt-dlp). Make sure that downloading a given video is allowed by its owner, by YouTube's Terms of Service, and by the laws where you live. Lyrics fetched from LrcLib belong to their respective rights holders.

The app is intended for private, personal use.

## License

[MIT](LICENSE) © 2026 Cristian Félix
