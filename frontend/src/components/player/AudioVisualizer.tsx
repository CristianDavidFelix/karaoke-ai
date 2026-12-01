import { useEffect, useRef, RefObject } from 'react';

interface AudioVisualizerProps {
  playing: boolean;
  audioRef: RefObject<HTMLAudioElement>;
}

export function AudioVisualizer({ playing, audioRef }: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const animRef = useRef<number>(0);

  useEffect(() => {
    if (!audioRef.current || !canvasRef.current) return;

    const audio = audioRef.current;
    const canvas = canvasRef.current;

    // Setup Web Audio API
    if (!ctxRef.current) {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      const source = ctx.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(ctx.destination);
      ctxRef.current = ctx;
      analyserRef.current = analyser;
      sourceRef.current = source;
    }

    const analyser = analyserRef.current!;
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    function draw() {
      animRef.current = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx2d = canvas.getContext('2d')!;

      analyser.getByteFrequencyData(dataArray);

      ctx2d.clearRect(0, 0, canvas.width, canvas.height);

      const barWidth = (canvas.width / bufferLength) * 2.5;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        const barHeight = (dataArray[i] / 255) * canvas.height;

        // Gradient per bar
        const hue = (i / bufferLength) * 60 + 240; // purple to pink
        const alpha = 0.6 + (dataArray[i] / 255) * 0.4;

        ctx2d.fillStyle = `hsla(${hue}, 100%, 70%, ${alpha})`;
        ctx2d.beginPath();
        ctx2d.roundRect(x, canvas.height - barHeight, barWidth - 1, barHeight, 2);
        ctx2d.fill();

        x += barWidth + 1;
      }
    }

    if (playing) {
      if (ctxRef.current.state === 'suspended') ctxRef.current.resume();
      draw();
    } else {
      cancelAnimationFrame(animRef.current);
      // Draw idle state
      const ctx2d = canvas.getContext('2d')!;
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      const barWidth = (canvas.width / 64) * 2.5;
      for (let i = 0; i < 64; i++) {
        const h = Math.random() * 6 + 2;
        const hue = (i / 64) * 60 + 240;
        ctx2d.fillStyle = `hsla(${hue}, 100%, 70%, 0.15)`;
        ctx2d.fillRect(i * (barWidth + 1), canvas.height - h, barWidth, h);
      }
    }

    return () => cancelAnimationFrame(animRef.current);
  }, [playing, audioRef]);

  return (
    <canvas
      ref={canvasRef}
      width={800}
      height={64}
      className="w-full h-full opacity-60"
      style={{ imageRendering: 'pixelated' }}
    />
  );
}
