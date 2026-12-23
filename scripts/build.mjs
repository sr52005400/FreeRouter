import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const nextBin = path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');
const tscBin = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
const copyAssetsScript = path.join(rootDir, 'scripts', 'copy-standalone-assets.mjs');
const tsconfigBuild = path.join(rootDir, 'tsconfig.build.json');

function runNode(scriptPath, args = [], extraEnv = {}) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

  if (result.error) {
    console.error(`[build] Failed to run ${path.basename(scriptPath)}:`, result.error);
    process.exit(1);
  }
  if (typeof result.status === 'number' && result.status !== 0) {
    process.exit(result.status);
  }
  if (result.signal) {
    console.error(`[build] Process terminated by signal ${result.signal}`);
    process.exit(1);
  }
}

// 1. Run production Next.js build (webpack + standalone trace) with linting and
//    inline tsc disabled so webpack never shares peak heap with a forked worker.
runNode(nextBin, ['build'], {
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
});

// 2. Copy static assets and runtime config into .next/standalone so the server
//    works regardless of working directory.
if (fs.existsSync(copyAssetsScript)) {
  runNode(copyAssetsScript);
}

// 3. Run TypeScript checking sequentially after webpack exits and frees memory.
if (fs.existsSync(tsconfigBuild)) {
  runNode(tscBin, ['--noEmit', '-p', tsconfigBuild]);
}
