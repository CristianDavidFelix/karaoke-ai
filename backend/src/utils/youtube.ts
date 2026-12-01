/** The video id in any common YouTube link, or '' when there isn't one. */
export function youtubeId(url: string): string {
  const m = /(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/.exec(url);
  return m ? m[1] : '';
}

const NOISE =
  /\b(official|oficial|video|v[ií]deo|lyrics?|letras?|audio|visuali[sz]er|hd|hq|4k|remaster(ed)?|en vivo|live|clip|mv|karaoke)\b/i;

/**
 * "Don Omar - Ella y Yo (Official Video) [HD]" → { artist: 'Don Omar', title: 'Ella y Yo' }.
 * LrcLib looks lyrics up by title and artist, and YouTube's titles carry the
 * artist and tags like "(Video Oficial)" that make that lookup miss.
 */
export function cleanYoutubeTitle(raw: string, channel = ''): { title: string; artist: string } {
  let t = raw;
  // drop bracketed tags that are video noise, keep "(feat. X)" and the like
  t = t.replace(/[([{]([^)\]}]*)[)\]}]/g, (all, inner) => (NOISE.test(inner) ? '' : all));
  t = t.replace(/\s*\|.*$/, ''); // "Title | Album 2010"
  t = t.replace(/\s{2,}/g, ' ').trim();
  const parts = t.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
  }
  const artist = channel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\b(official|oficial)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { artist, title: t };
}
