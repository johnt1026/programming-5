import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const names = ['tickets', 'workflow', 'audit', 'realtime'];
let stopping = false;
const children = names.map(name => {
  const script = fileURLToPath(new URL('./services/' + name + '.js', import.meta.url));
  return spawn(process.execPath, [script], { stdio: 'inherit' });
});

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}

for (const child of children) {
  child.on('exit', () => stop(1));
  child.on('error', error => {
    console.error(error);
    stop(1);
  });
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
