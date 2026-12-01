#!/usr/bin/env node
/** Lints and format-checks the Python code with Ruff (pip install -r requirements-dev.txt). */
const { spawnSync } = require('child_process');
const path = require('path');
const { resolvePython } = require('./python');

const root = path.resolve(__dirname, '..');
const python = process.env.PYTHON || resolvePython(path.join(root, 'ai-services'));
const ruff = (...args) => spawnSync(python, ['-m', 'ruff', ...args], { cwd: root, stdio: 'inherit' });

if (spawnSync(python, ['-m', 'ruff', '--version'], { stdio: 'ignore' }).status !== 0) {
  console.error(`Ruff is not installed for ${python}. Run: ${python} -m pip install -r requirements-dev.txt`);
  process.exit(1);
}
const steps = process.argv.includes('--fix')
  ? [
      ['check', '--fix', '.'],
      ['format', '.'],
    ]
  : [
      ['check', '.'],
      ['format', '--check', '.'],
    ];
for (const args of steps) {
  if (ruff(...args).status !== 0) process.exit(1);
}
