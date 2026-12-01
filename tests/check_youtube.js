// Auto-chequeo: limpieza de títulos de YouTube y lectura del id del video.
//   node tests/check_youtube.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'utils', 'youtube.ts'), 'utf8');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { cleanYoutubeTitle: c, youtubeId: id } = mod.exports;
const cases = [
  [['Don Omar - Ella y Yo (Official Video) [HD]', 'Don Omar'], { artist: 'Don Omar', title: 'Ella y Yo' }],
  [
    ['Bad Bunny - Tití Me Preguntó (Video Oficial) | Un Verano Sin Ti', 'Bad Bunny'],
    { artist: 'Bad Bunny', title: 'Tití Me Preguntó' },
  ],
  [
    ['Colgando en tus Manos (feat. Marta Sánchez) [Letra]', 'Carlos Baute - Topic'],
    { artist: 'Carlos Baute', title: 'Colgando en tus Manos (feat. Marta Sánchez)' },
  ],
  [
    ['Vicente Fernández — Mujeres Divinas (En Vivo)', 'VicenteFernandezVEVO'],
    { artist: 'Vicente Fernández', title: 'Mujeres Divinas' },
  ],
  [['Jueves', 'La Oreja de Van Gogh - Topic'], { artist: 'La Oreja de Van Gogh', title: 'Jueves' }],
];
for (const [[raw, ch], want] of cases) {
  assert.deepStrictEqual(c(raw, ch), want, `${raw}`);
  console.log(`  ok  ${raw}  →  ${want.artist} / ${want.title}`);
}
assert.strictEqual(id('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
assert.strictEqual(id('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.strictEqual(id('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.strictEqual(id('https://example.com'), '');
console.log('  OK');
