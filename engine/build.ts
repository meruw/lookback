// Tests the engine, builds it and puts the result where Lookback loads it: npm run engine
// Needs Rust (https://rustup.rs). Only for people who change the engine: the result is in git.
import { spawnSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Not inside the project: the Windows linker gives up on long paths.
const work = process.env.CARGO_TARGET_DIR ?? join(tmpdir(), 'lookback-engine'),
  out = fileURLToPath(new URL('../src/engine.wasm', import.meta.url));

for (const args of [
  ['test', '--quiet'],
  ['build', '--release', '--target', 'wasm32-unknown-unknown']
]) {
  const { status, error } = spawnSync('cargo', args, {
    cwd: import.meta.dirname,
    env: { ...process.env, CARGO_TARGET_DIR: work },
    stdio: 'inherit'
  });
  if (error) console.error('Cargo could not be started. Is Rust installed? See https://rustup.rs');
  if (status !== 0) process.exit(status ?? 1);
}
copyFileSync(join(work, 'wasm32-unknown-unknown', 'release', 'lookback_engine.wasm'), out);
console.log(`src/engine.wasm is ready, ${Math.round(statSync(out).size / 1024)} KB.`);
