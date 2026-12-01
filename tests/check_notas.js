// Auto-chequeo: la melodía se convierte en bloques de notas correctos.
//   node tests/check_notas.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs
  .readFileSync(path.join(ROOT, 'frontend', 'src', 'utils', 'notes.ts'), 'utf8')
  .replace(/^import type .*$/m, '');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { buildNoteBars, noteRange, foldTo } = mod.exports;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const frames = [];
let seed = 3;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
// La (57) 0-0.5 s con vibrato, silencio, Do (60) 0.7-1.2 s, un pico suelto de 20 ms
for (let t = 0; t < 1.5; t += 0.01) {
  let f = 0;
  if (t < 0.5) f = hz(57 + 0.3 * Math.sin(t * 40) + 0.1 * rnd());
  else if (t >= 0.7 && t < 1.2) f = hz(60 + 0.1 * rnd());
  else if (t >= 1.3 && t < 1.32) f = hz(70);
  frames.push({ time: +t.toFixed(2), frequency: f, confidence: 1 });
}
const bars = buildNoteBars(frames);
assert.strictEqual(bars.length, 2, JSON.stringify(bars));
assert.strictEqual(bars[0].midi, 57);
assert.strictEqual(bars[1].midi, 60);
assert(bars[0].start <= 0.01 && bars[0].end >= 0.48, 'el La dura medio segundo pese al vibrato');
const [lo, hi] = noteRange(bars);
assert(lo < 57 && hi > 60 && hi - lo >= 12, `rango ${lo}-${hi}`);
assert.strictEqual(foldTo(45, 57), 57, 'una octava abajo se dibuja sobre la nota');
assert.strictEqual(foldTo(70, 57), 58, 'un semitono arriba queda un semitono arriba');
console.log('  OK');
