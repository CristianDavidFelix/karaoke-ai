/**
 * Locates the Python interpreter for ai-services: the project's virtual
 * environment (created by scripts/setup.js) if present, else the system one.
 */
const fs = require('fs');
const path = require('path');

function venvPython(aiDir) {
  return process.platform === 'win32'
    ? path.join(aiDir, '.venv', 'Scripts', 'python.exe')
    : path.join(aiDir, '.venv', 'bin', 'python');
}

function resolvePython(aiDir) {
  const vpy = venvPython(aiDir);
  if (fs.existsSync(vpy)) return vpy;
  return process.platform === 'win32' ? 'python' : 'python3';
}

module.exports = { venvPython, resolvePython };
