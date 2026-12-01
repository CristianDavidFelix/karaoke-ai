// Auto-chequeo del guardia de red del backend (backend/src/utils/guard.ts).
// Corre sin levantar el servidor: transpila el archivo y le da una base falsa.
//   node tests/check_guard.js
const path = require('path'),
  fs = require('fs'),
  assert = require('assert');
const ROOT = path.join(__dirname, '..');
const ts = require(path.join(ROOT, 'node_modules', 'typescript'));

let remoteOn = true;
const fakeDb = { getDatabase: () => ({ prepare: () => ({ get: () => ({ value: JSON.stringify(remoteOn) }) }) }) };
const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'utils', 'guard.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', js)(
  (m) => (m === '../db/database' ? fakeDb : require(m)),
  mod,
  mod.exports,
);
const { guardRequests, socketAllowed } = mod.exports;

function run(method, p, ip, origin) {
  let status = 200,
    passed = false;
  const req = {
    method,
    path: p,
    socket: { remoteAddress: ip },
    headers: { host: '192.168.1.10:3001', ...(origin ? { origin } : {}) },
  };
  const res = {
    status(c) {
      status = c;
      return this;
    },
    json() {
      return this;
    },
    send() {
      return this;
    },
  };
  guardRequests(req, res, () => {
    passed = true;
  });
  return passed ? 'ok' : status;
}
const PC = '127.0.0.1',
  PHONE = '192.168.1.55';
const cases = [
  ['PC borra canción', run('DELETE', '/api/songs/abc', PC), 'ok'],
  ['celular lee biblioteca', run('GET', '/api/songs', PHONE), 'ok'],
  ['celular agrega a la cola', run('POST', '/api/queue', PHONE), 'ok'],
  ['celular quita de la cola', run('DELETE', '/api/queue/abc-123', PHONE), 'ok'],
  ['celular pide de YouTube', run('POST', '/api/songs/youtube', PHONE), 'ok'],
  ['celular borra canción', run('DELETE', '/api/songs/abc', PHONE), 403],
  ['celular sube archivo', run('POST', '/api/songs/upload', PHONE), 403],
  ['celular cambia ajustes', run('PATCH', '/api/settings', PHONE), 403],
  ['celular borra perfil', run('DELETE', '/api/profiles/x', PHONE), 403],
  ['otra web borra desde la PC', run('DELETE', '/api/songs/abc', PC, 'https://malo.com'), 403],
  ['dev Vite escribe', run('PATCH', '/api/settings', PC, 'http://localhost:5173'), 'ok'],
];
remoteOn = false;
cases.push(['remoto apagado: celular lee', run('GET', '/api/songs', PHONE), 403]);
cases.push(['remoto apagado: PC sigue', run('GET', '/api/songs', PC), 'ok']);
cases.push(['remoto apagado: socket cel', socketAllowed(PHONE), false]);
for (const [name, got, want] of cases) {
  assert.strictEqual(got, want, `${name}: dio ${got}, esperaba ${want}`);
  console.log(`  ok  ${name}`);
}
console.log('  OK');
