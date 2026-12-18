import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const standaloneDir = path.join(rootDir, '.next', 'standalone');

if (!fs.existsSync(standaloneDir)) {
  process.exit(0);
}

const copyTargets = [
  {
    src: path.join(rootDir, '.next', 'static'),
    dest: path.join(standaloneDir, '.next', 'static'),
  },
  {
    src: path.join(rootDir, 'public'),
    dest: path.join(standaloneDir, 'public'),
  },
  {
    src: path.join(rootDir, 'firebase-applet-config.json'),
    dest: path.join(standaloneDir, 'firebase-applet-config.json'),
  },
];

for (const { src, dest } of copyTargets) {
  if (!fs.existsSync(src)) {
    continue;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}
