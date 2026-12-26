import { spawn } from 'child_process';

const processes = [
  spawn('npm.cmd', ['--prefix', 'server', 'run', 'dev'], { stdio: 'inherit', shell: true }),
  spawn('npm.cmd', ['--prefix', 'client', 'run', 'dev'], { stdio: 'inherit', shell: true }),
];

function shutdown() {
  for (const p of processes) {
    p.kill();
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
