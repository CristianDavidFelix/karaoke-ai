// Auto-chequeo del dueto: parte de cada momento y sugerencia por registro de voz.
//   node tests/check_dueto.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs
  .readFileSync(path.join(ROOT, 'frontend', 'src', 'utils', 'duet.ts'), 'utf8')
  .replace(/^import type .*$/m, '');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { partAt, suggestParts, hasParts } = mod.exports;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const line = (s, e, part) => ({ text: 'x', start: s, end: e, words: [], part });

const lines = [line(0, 2, 1), line(2, 4, 2), line(5, 7, 3), line(8, 9)];
assert.strictEqual(partAt(lines, 1), 1);
assert.strictEqual(partAt(lines, 3), 2);
assert.strictEqual(partAt(lines, 6), 3);
assert.strictEqual(partAt(lines, 4.5), 0);
assert.strictEqual(partAt(lines, 8.5), 0);
assert(hasParts(lines));
assert(!hasParts([line(0, 1)]));

// hombre (~Re3, midi 50) y mujer (~La4, midi 69) alternando
function frames(spec) {
  const f = [];
  spec.forEach(([s, e, m]) => {
    for (let t = s; t < e; t += 0.01)
      f.push({ time: +t.toFixed(2), frequency: hz(m + Math.sin(t * 30) * 0.4), confidence: 1 });
  });
  return f;
}
const L = [line(0, 2), line(2, 4), line(4, 6), line(6, 8), line(8, 10)];
const mixed = suggestParts(
  L,
  frames([
    [0, 2, 50],
    [2, 4, 69],
    [4, 6, 52],
    [6, 8, 68],
    [8, 10, 49],
  ]),
);
assert.deepStrictEqual(mixed, [1, 2, 1, 2, 1], JSON.stringify(mixed));
// dos hombres con el mismo registro: no adivina
assert.strictEqual(
  suggestParts(
    L,
    frames([
      [0, 2, 50],
      [2, 4, 52],
      [4, 6, 51],
      [6, 8, 53],
      [8, 10, 50],
    ]),
  ),
  null,
);
console.log('  OK');
