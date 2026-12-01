#!/usr/bin/env node
/**
 * Runs every self-check in tests/: check_*.js with Node, check_*.py with the
 * ai-services Python (its .venv if present; override with PYTHON=...).
 * The checks need no AI models: heavy imports are stubbed inside each file.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { resolvePython } = require('../scripts/python');

const dir = __dirname;
const python = process.env.PYTHON || resolvePython(path.join(dir, '..', 'ai-services'));
const files = fs
  .readdirSync(dir)
  .filter((f) => /^check_.*\.(js|py)$/.test(f))
  .sort();

let failed = 0;
for (const file of files) {
  const cmd = file.endsWith('.py') ? python : process.execPath;
  const result = spawnSync(cmd, [path.join(dir, file)], {
    encoding: 'utf8',
    // the checks print accents and arrows; Windows consoles default to cp1252
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  if (result.status === 0) {
    console.log(`PASS  ${file}`);
  } else {
    failed++;
    console.log(
      `FAIL  ${file}\n${result.stdout || ''}${result.stderr || ''}${result.error ? result.error.message : ''}`,
    );
  }
}
console.log(`\n${files.length - failed}/${files.length} checks passed`);
process.exit(failed ? 1 : 0);
