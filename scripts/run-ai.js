#!/usr/bin/env node
/** Starts the Python AI service with the project's virtual environment. */
const { spawn } = require('child_process');
const path = require('path');
const { resolvePython } = require('./python');

const aiDir = path.resolve(__dirname, '..', 'ai-services');
const child = spawn(resolvePython(aiDir), ['main.py'], { cwd: aiDir, stdio: 'inherit' });
child.on('error', (e) => {
  console.error(`Could not start the AI service: ${e.message}. Run \`npm run setup\` first.`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));
