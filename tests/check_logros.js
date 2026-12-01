// Auto-chequeo de los logros.
//   node tests/check_logros.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'services', 'achievements.ts'), 'utf8');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { achievements, newlyUnlocked } = mod.exports;
const row = (song, acc, grade, at, extra = {}) => ({
  song_id: song,
  accuracy: acc,
  grade,
  max_combo: 10,
  played_at: at,
  mode: 'solo',
  won: 0,
  ...extra,
});
const has = (rows) =>
  new Set(
    achievements(rows)
      .filter((a) => a.unlocked)
      .map((a) => a.id),
  );

assert.strictEqual(has([]).size, 0, 'sin cantar no hay logros');
const one = [row('a', 0.62, 'B', '2026-11-18 03:00:00')];
assert.deepStrictEqual([...has(one)].sort(), ['nota_b', 'primera']);
// 5 canciones la misma noche (de 21:00 a 01:00 hora Ecuador = 02:00 a 06:00 UTC)
const night = ['02', '03', '04', '05', '06'].map((h, i) => row('s' + i, 0.4, 'D', `2026-11-18 ${h}:00:00`));
assert(has(night).has('noche'), 'noche larga cruza la medianoche');
const twoNights = night
  .slice(0, 3)
  .concat([row('x', 0.4, 'D', '2026-11-19 03:00:00'), row('y', 0.4, 'D', '2026-11-19 04:00:00')]);
assert(!has(twoNights).has('noche'), 'dos noches distintas no cuentan como una');
// superación: 50% y luego 61% en la misma canción
assert(has([row('a', 0.5, 'C', '2026-11-18 03:00:00'), row('a', 0.61, 'B', '2026-11-19 03:00:00')]).has('mejora'));
assert(
  !has([row('a', 0.61, 'B', '2026-11-18 03:00:00'), row('a', 0.5, 'C', '2026-11-19 03:00:00')]).has('mejora'),
  'empeorar no es superación',
);
// versus
const v = [row('a', 0.7, 'B', '2026-11-18 03:00:00', { mode: 'versus', won: 1 })];
assert(has(v).has('versus') && !has(v).has('invicto'));
// recién desbloqueados
const gained = newlyUnlocked(one, one.concat([row('b', 0.75, 'A', '2026-11-18 04:00:00')])).map((a) => a.id);
assert.deepStrictEqual(gained, ['nota_a']);
console.log('  OK');
