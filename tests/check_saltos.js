// Auto-chequeo: saltarse el intro está bien, saltarse estrofas no.
//   node tests/check_saltos.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs
  .readFileSync(path.join(ROOT, 'frontend', 'src', 'utils', 'pitch.ts'), 'utf8')
  .replace(/^import type .*$/m, '');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const { voicedShareIn } = mod.exports;

// canción de 200 s: intro de 40 s sin voz, luego canto hasta el 190
const frames = [];
for (let t = 0; t < 200; t += 0.01) frames.push({ time: t, frequency: t >= 40 && t < 190 ? 220 : 0 });
const share = (r) => voicedShareIn(frames, r);
assert.strictEqual(
  share([
    [0, 40],
    [199.5, 201],
  ]),
  0,
  'saltar el intro no salta canto',
);
assert(
  share([
    [0, 40],
    [60, 120],
    [199, 201],
  ]) > 0.35,
  'saltar estrofas sí',
);
assert(Math.abs(share([[160, 201]]) - 0.2) < 0.01, 'cortar a los 160 s deja fuera el 20% cantado');
assert.strictEqual(share([]), 0);
console.log('  OK');
