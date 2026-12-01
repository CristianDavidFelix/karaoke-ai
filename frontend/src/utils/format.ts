export function formatDuration(seconds: number): string {
  if (!seconds || isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// SQLite's datetime('now') returns "YYYY-MM-DD HH:MM:SS" in UTC with no zone
// marker, which browsers read as *local* time. Every timestamp was therefore
// shifted by the local offset ("just now" showed up as hours ago).
function parseDbDate(dateStr: string): Date {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(dateStr.trim());
  return new Date(m ? `${m[1]}T${m[2]}Z` : dateStr);
}

export function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  return parseDbDate(dateStr).toLocaleDateString('es', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatRelative(dateStr: string): string {
  if (!dateStr) return '';
  const diff = Date.now() - parseDbDate(dateStr).getTime();
  const minutes = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  if (hours < 24) return `hace ${hours} h`;
  if (days < 7) return `hace ${days} d`;
  return formatDate(dateStr);
}

export function formatScore(score: number): string {
  return Math.round(score).toLocaleString();
}

export function gradeColor(grade: string): string {
  const map: Record<string, string> = {
    S: '#ffd23f',
    A: '#4be38a',
    B: '#5ec8ff',
    C: '#c58bff',
    D: '#ff9a3d',
    F: '#ff4d4d',
  };
  return map[grade] || '#ffffff';
}
