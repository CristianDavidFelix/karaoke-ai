// Auto-chequeo: recortar una línea larga no borra palabras de la pantalla.
//   node tests/check_lineas.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs
  .readFileSync(path.join(ROOT, 'frontend', 'src', 'utils', 'lyrics.ts'), 'utf8')
  .replace(/^import type .*$/m, '');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { trimLongLines } = mod.exports;
const words = ['Ven', 'ven', 'ven'].map((w, i) => ({ word: w, start: 10 + i * 10, end: 20 + i * 10, score: 1 }));
const [line] = trimLongLines([{ text: 'Ven ven ven', start: 10, end: 40, words }]);
assert.strictEqual(line.words.length, 3, 'no se pierde ninguna palabra');
assert(line.end < 20 && line.words[2].end <= line.end + 1e-9, 'la línea termina donde termina el canto');
const corta = { text: 'Hola', start: 0, end: 3, words: [{ word: 'Hola', start: 0, end: 3, score: 1 }] };
assert.deepStrictEqual(trimLongLines([corta])[0], corta, 'una línea normal no cambia');
console.log('  OK');
