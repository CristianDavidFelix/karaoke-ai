# KaraokeAI

**Convierte las canciones que importas en karaoke, desde tu propia computadora.** Quita la voz, sincroniza la letra palabra por palabra (con un editor para corregirla cuando falla) y te pone puntaje en vivo mientras cantas. El procesamiento con IA corre en tu equipo: no hay nube, cuentas ni suscripciones. Para buscar la letra, envía el título y el artista a LrcLib.

[English](README.md)

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="Cantando una canción: letra, notas y puntaje en vivo" width="800">
</p>

## Qué hace

- **Separación de voz** con Demucs (`htdemucs`): cantas sobre la pista instrumental.
- **Letra sincronizada** con LrcLib y Whisper. Si LrcLib tiene la letra sincronizada, se usa tal cual. Si solo tiene el texto, Whisper escucha la voz y le pone el tiempo a cada palabra. Si no la tiene, Whisper la transcribe. También puedes pegar tu propia letra.
- **Puntaje por afinación** en tiempo real. Combina tres medidas: entrega (cantaste cuando tocaba), melodía (tu voz sube y baja con la canción) y afinación (en tu propio tono). La fórmula está en el [README en inglés](README.md#how-the-score-is-calculated).
- **El celular como control remoto:** escaneas un QR y, desde el navegador del celular, buscas canciones y armas la cola. No hay que instalar nada.
- Cola de fiesta, perfiles, ranking, duetos con dos micrófonos, cambio de tono y prueba de sonido.

## Stack

Electron 28 · React 18 + TypeScript + Vite · Node.js/Express + Socket.IO · SQLite · Python/FastAPI · PyTorch (Demucs, Whisper, torchcrepe) · FFmpeg · yt-dlp

## Instalación

Necesitas Node.js 18 o superior, Python 3.10–3.12 y FFmpeg. La GPU NVIDIA es opcional.

```bash
git clone https://github.com/CristianDavidFelix/karaoke-ai.git
cd karaoke-ai
node scripts/setup.js
npm start
```

En Windows también puedes abrir `start.bat`. La arquitectura, las decisiones técnicas y las limitaciones están en el [README en inglés](README.md).

## Aviso legal

KaraokeAI no incluye ni distribuye música, letras ni videos. **Cada usuario es responsable del contenido que importa** y de tener derecho a usarlo, incluido lo que descargue de YouTube con yt-dlp. La app está pensada para uso personal y privado.

## Licencia

[MIT](LICENSE) © 2026 Cristian Félix
