import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npmCli = process.env.npm_execpath;
const command = npmCli
  ? process.execPath
  : process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npmArgs = npmCli ? [npmCli] : [];

const services = [
  { name: 'backend', cwd: path.join(root, 'backend'), args: [...npmArgs, 'run', 'dev'] },
  { name: 'frontend', cwd: path.join(root, 'frontend'), args: [...npmArgs, 'run', 'dev'] },
];

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

for (const service of services) {
  const child = spawn(command, service.args, {
    cwd: service.cwd,
    stdio: 'inherit',
    env: process.env,
  });

  child.on('error', (error) => {
    console.error(`[${service.name}] failed to start: ${error.message}`);
    shutdown(1);
  });

  child.on('exit', (code) => {
    console.log(`[${service.name}] stopped (exit code ${code ?? 0})`);
    shutdown(code ?? 0);
  });

  children.push(child);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
