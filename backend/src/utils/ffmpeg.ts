import { execFile } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(execFile);

export interface AudioInfo {
  duration: number;
  bitrate: number;
  sampleRate: number;
  channels: number;
  codec: string;
}

export async function getAudioInfo(filePath: string): Promise<AudioInfo> {
  const { stdout } = await execAsync('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const data = JSON.parse(stdout);
  const fmt = data.format ?? {};
  const audio = (data.streams ?? []).find((s: Record<string, unknown>) => s.codec_type === 'audio') ?? {};

  return {
    duration: parseFloat(fmt.duration ?? '0'),
    bitrate: parseInt(fmt.bit_rate ?? '0', 10),
    sampleRate: parseInt(audio.sample_rate ?? '44100', 10),
    channels: parseInt(audio.channels ?? '2', 10),
    codec: String(audio.codec_name ?? 'unknown'),
  };
}
