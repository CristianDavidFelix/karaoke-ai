// Auto-chequeo de la medición del retraso parlante → micrófono.
//   node tests/check_latencia.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));
const src = fs.readFileSync(path.join(ROOT, 'frontend', 'src', 'utils', 'latency.ts'), 'utf8');
const mod = { exports: {} };
new Function(
  'module',
  'exports',
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(mod, mod.exports);
const { detectLatency } = mod.exports;

function record(delay, { noise = 0.003, miss = [] } = {}) {
  const sr = 48000,
    t0 = 0.0,
    len = sr * 6,
    beeps = [1, 1.7, 2.4, 3.1, 3.8, 4.5];
  const x = new Float32Array(len);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let i = 0; i < len; i++) x[i] = noise * rnd();
  beeps.forEach((b, k) => {
    if (miss.includes(k)) return;
    const s = Math.round((b + delay) * sr);
    for (let i = 0; i < sr * 0.04; i++) x[s + i] += 0.3 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  });
  const blocks = [];
  for (let i = 0; i < len; i += 128) blocks.push({ t: t0 + i / sr, d: x.slice(i, i + 128) });
  return detectLatency(blocks, sr, beeps);
}
for (const d of [0.05, 0.12, 0.26]) {
  const r = record(d);
  assert(r && Math.abs(r.ms - d * 1000) <= 3, `retraso ${d * 1000} ms medido ${r && r.ms}`);
  console.log(`  ok  ${d * 1000} ms -> medido ${r.ms} ms (dispersión ${r.spreadMs} ms)`);
}
assert(record(0.2, { miss: [1] }).heard === 5, 'tolera un pitido perdido');
assert.strictEqual(record(0.2, { miss: [0, 1, 2, 3] }), null, 'sin pitidos no inventa un valor');
const ruidoso = record(0.2, { noise: 0.5 });
assert(ruidoso === null || ruidoso.spreadMs > 40, 'con ruido fuerte no da un valor falso como si fuera bueno');
console.log('  OK');
