import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const exePath = resolve('release/win-unpacked/DEADBLOCK.exe');
const outShot = resolve('.smoke/smoke.png');

if (!existsSync(exePath)) {
  console.error('Missing unpacked binary:', exePath);
  process.exit(1);
}

console.log('Launching smoke test:', exePath);
const child = spawn(exePath, [], {
  env: { ...process.env, DEADBLOCK_SMOKE: outShot },
  stdio: 'inherit',
});

child.on('exit', (code) => {
  if (code !== 0) {
    console.error('DEADBLOCK smoke exited with non-zero code:', code);
    process.exit(code ?? 1);
  }
  if (!existsSync(outShot) || statSync(outShot).size < 1000) {
    console.error('Smoke screenshot missing or empty:', outShot);
    process.exit(1);
  }
  console.log('Smoke test PASSED. Screenshot:', outShot, statSync(outShot).size, 'bytes');
  process.exit(0);
});
