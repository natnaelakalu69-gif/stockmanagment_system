import { spawn } from 'node:child_process';

const npmCli = process.env.npm_execpath;
const command = npmCli ? process.execPath : 'npm';
const npmArgs = npmCli ? [npmCli] : [];

const services = [
  { name: 'backend', args: [...npmArgs, 'run', 'dev', '--workspace', 'backend'] },
  { name: 'frontend', args: [...npmArgs, 'run', 'dev', '--workspace', 'frontend'] },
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
    stdio: 'inherit',
    env: process.env,
  });

  child.on('exit', (code) => {
    console.log(`[${service.name}] stopped (exit code ${code ?? 0})`);
    shutdown(code ?? 0);
  });

  children.push(child);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
