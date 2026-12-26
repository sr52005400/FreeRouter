import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  MAX_PUBLISHED_FILES,
  MAX_PUBLISHED_TOTAL_BYTES,
  MAX_WORKSPACE_FILE_BYTES,
  inferMimeType,
  normalizePublishDomain,
  resolveSafeWorkspacePath,
  sanitizeSessionId,
  truncateOutput,
  validateTerminalCommand,
} from './agent-validation';
import type {
  AgentSessionInfo,
  ContainerBackend,
  PublishedAppRecord,
  WorkspaceFileEntry,
} from './types';

const execFileAsync = promisify(execFile);

export type {
  AgentSessionInfo,
  ContainerBackend,
  PublishedAppRecord,
  WorkspaceFileEntry,
};

export interface TerminalExecResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  backend: ContainerBackend;
  blocked?: boolean;
}

interface InternalSession {
  sessionId: string;
  backend: ContainerBackend;
  containerName: string;
  image: string | null;
  workspaceDir: string;
  createdAt: number;
  lastActiveAt: number;
}

const DEFAULT_DOCKER_IMAGE = process.env.FREEAGENT_DOCKER_IMAGE?.trim() || 'node:20-alpine';
const SESSIONS_ROOT = path.resolve(
  process.env.FREEAGENT_SESSIONS_DIR?.trim() || path.join(os.tmpdir(), 'freerouter-agent-sessions')
);
const PUBLISHED_ROOT = path.resolve(
  process.env.FREEAGENT_DATA_DIR?.trim() ||
    path.join(process.cwd(), '.freerouter-data', 'apps', 'public')
);
const DOCKER_PROBE_TTL_MS = 60_000;

declare global {
  var __freeAgentSessions: Map<string, InternalSession> | undefined;
  var __freeAgentDockerProbe: { available: boolean; checkedAt: number } | undefined;
}

function getSessionsMap(): Map<string, InternalSession> {
  if (!globalThis.__freeAgentSessions) {
    globalThis.__freeAgentSessions = new Map<string, InternalSession>();
  }
  return globalThis.__freeAgentSessions;
}

export async function isDockerAvailable(): Promise<boolean> {
  const cached = globalThis.__freeAgentDockerProbe;
  if (cached && Date.now() - cached.checkedAt < DOCKER_PROBE_TTL_MS) {
    return cached.available;
  }

  let available = false;
  try {
    await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      timeout: 3000,
    });
    available = true;
  } catch {
    available = false;
  }

  globalThis.__freeAgentDockerProbe = { available, checkedAt: Date.now() };
  return available;
}

function getSessionWorkspaceDir(sessionId: string): string {
  return path.join(SESSIONS_ROOT, sessionId);
}

async function seedDefaultWorkspace(workspaceDir: string): Promise<void> {
  const indexPath = path.join(workspaceDir, 'index.html');
  try {
    await fs.access(indexPath);
    return;
  } catch {
    // create starter workspace files
  }

  const starterHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FreeAgent Workspace</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: system-ui, -apple-system, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      padding: 24px;
    }
    main {
      max-width: 520px;
      text-align: center;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 36px 28px;
    }
    h1 { margin: 0 0 10px; font-size: 24px; letter-spacing: -0.02em; }
    p { margin: 0; font-size: 14px; line-height: 1.6; color: #475569; }
    code { background: #f1f5f9; padding: 2px 6px; border-radius: 6px; font-size: 12px; }
  </style>
</head>
<body>
  <main>
    <h1>Ready to build</h1>
    <p>Ask FreeAgent to create a website, interactive tool, or browser game in this workspace, then click <strong>Publish</strong> to host it at <code>/apps/public/&lt;domain&gt;</code>.</p>
  </main>
</body>
</html>
`;
  await fs.writeFile(indexPath, starterHtml, 'utf8');
  await fs.writeFile(
    path.join(workspaceDir, 'README.md'),
    '# FreeAgent Session Workspace\n\nEdit files here or ask the agent to build and test an app.\nUse the Publish button to host this folder at `/apps/public/<domain>`.\n',
    'utf8'
  );
}

async function countFilesRecursive(dir: string, limit = 500): Promise<number> {
  let count = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (count >= limit) break;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'tmp') continue;
      if (entry.isDirectory()) {
        count += await countFilesRecursive(path.join(dir, entry.name), limit - count);
      } else {
        count += 1;
      }
    }
  } catch {
    return count;
  }
  return count;
}

export async function createOrResumeSession(requestedId?: string | null): Promise<AgentSessionInfo> {
  const sessions = getSessionsMap();
  const validRequested = sanitizeSessionId(requestedId);
  const sessionId = validRequested || randomUUID();
  const existing = sessions.get(sessionId);

  if (existing) {
    existing.lastActiveAt = Date.now();
    await fs.mkdir(existing.workspaceDir, { recursive: true });
    return {
      sessionId: existing.sessionId,
      backend: existing.backend,
      containerName: existing.containerName,
      image: existing.image,
      createdAt: existing.createdAt,
      lastActiveAt: existing.lastActiveAt,
      fileCount: await countFilesRecursive(existing.workspaceDir),
    };
  }

  const workspaceDir = getSessionWorkspaceDir(sessionId);
  await fs.mkdir(workspaceDir, { recursive: true });
  await fs.mkdir(path.join(workspaceDir, 'tmp'), { recursive: true });
  await seedDefaultWorkspace(workspaceDir);

  const shortId = sessionId.slice(0, 12).replace(/[^a-f0-9]/g, '');
  const containerName = `freerouter-agent-${shortId}`;
  const dockerReady = await isDockerAvailable();

  let backend: ContainerBackend = 'sandbox';
  let image: string | null = null;

  if (dockerReady) {
    try {
      await execFileAsync(
        'docker',
        [
          'run',
          '-d',
          '--rm',
          '--name',
          containerName,
          '--memory=512m',
          '--cpus=1',
          '--pids-limit=128',
          '--network=none',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '-w',
          '/workspace',
          '-v',
          `${workspaceDir}:/workspace`,
          DEFAULT_DOCKER_IMAGE,
          'sleep',
          '3600',
        ],
        { timeout: 15_000 }
      );
      backend = 'docker';
      image = DEFAULT_DOCKER_IMAGE;
    } catch {
      backend = 'sandbox';
      image = null;
    }
  }

  const now = Date.now();
  const session: InternalSession = {
    sessionId,
    backend,
    containerName,
    image,
    workspaceDir,
    createdAt: now,
    lastActiveAt: now,
  };
  sessions.set(sessionId, session);

  return {
    sessionId,
    backend,
    containerName,
    image,
    createdAt: now,
    lastActiveAt: now,
    fileCount: await countFilesRecursive(workspaceDir),
  };
}

async function ensureSession(sessionId: string): Promise<InternalSession> {
  const clean = sanitizeSessionId(sessionId);
  if (!clean) {
    throw new Error('Invalid session ID.');
  }
  const sessions = getSessionsMap();
  const existing = sessions.get(clean);
  if (existing) {
    existing.lastActiveAt = Date.now();
    await fs.mkdir(existing.workspaceDir, { recursive: true });
    return existing;
  }
  await createOrResumeSession(clean);
  const created = sessions.get(clean);
  if (!created) throw new Error('Unable to initialize agent session.');
  return created;
}

export async function destroySession(sessionId: string): Promise<boolean> {
  const clean = sanitizeSessionId(sessionId);
  if (!clean) return false;
  const sessions = getSessionsMap();
  const existing = sessions.get(clean);
  sessions.delete(clean);

  if (existing?.backend === 'docker') {
    try {
      await execFileAsync('docker', ['rm', '-f', existing.containerName], { timeout: 5000 });
    } catch {
      // container may already be removed
    }
  }

  try {
    await fs.rm(getSessionWorkspaceDir(clean), { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
  return true;
}

async function verifyNoSymlinkEscape(rootDir: string, candidatePath: string): Promise<boolean> {
  try {
    const normalizedRoot = path.resolve(rootDir);
    const realRoot = await fs.realpath(normalizedRoot);
    let checkTarget = path.resolve(candidatePath);
    try {
      const realTarget = await fs.realpath(checkTarget);
      return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
    } catch {
      checkTarget = path.dirname(checkTarget);
      while (checkTarget === normalizedRoot || checkTarget.startsWith(normalizedRoot + path.sep)) {
        try {
          const realParent = await fs.realpath(checkTarget);
          return realParent === realRoot || realParent.startsWith(realRoot + path.sep);
        } catch {
          const next = path.dirname(checkTarget);
          if (next === checkTarget) break;
          checkTarget = next;
        }
      }
      return false;
    }
  } catch {
    return false;
  }
}

export async function listWorkspaceFiles(
  sessionId: string,
  subPath = ''
): Promise<WorkspaceFileEntry[]> {
  const session = await ensureSession(sessionId);
  const safe = resolveSafeWorkspacePath(session.workspaceDir, subPath, { allowRoot: true });
  if (!safe.ok) throw new Error(safe.error);

  const okReal = await verifyNoSymlinkEscape(session.workspaceDir, safe.absolutePath);
  if (!okReal) throw new Error('Path resolves outside the workspace.');

  const results: WorkspaceFileEntry[] = [];

  async function walk(dir: string, depth: number) {
    if (depth > 5 || results.length >= 250) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (results.length >= 250) break;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'tmp') continue;
      if (entry.isSymbolicLink()) continue;

      const full = path.join(dir, entry.name);
      const rel = path.relative(session.workspaceDir, full).replace(/\\/g, '/');
      try {
        const stat = await fs.stat(full);
        results.push({
          path: rel,
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : 'file',
          size: entry.isDirectory() ? 0 : stat.size,
          modifiedAt: Math.round(stat.mtimeMs),
        });
        if (entry.isDirectory()) {
          await walk(full, depth + 1);
        }
      } catch {
        // skip unreadable entry
      }
    }
  }

  await walk(safe.absolutePath, 0);
  return results;
}

export async function readWorkspaceFile(
  sessionId: string,
  filePath: string
): Promise<{ path: string; content: string; size: number }> {
  const session = await ensureSession(sessionId);
  const safe = resolveSafeWorkspacePath(session.workspaceDir, filePath);
  if (!safe.ok) throw new Error(safe.error);

  const okReal = await verifyNoSymlinkEscape(session.workspaceDir, safe.absolutePath);
  if (!okReal) throw new Error('Path resolves outside the workspace.');

  const stat = await fs.stat(safe.absolutePath);
  if (!stat.isFile()) {
    throw new Error(`"${safe.relativePath}" is not a file.`);
  }
  if (stat.size > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error('File exceeds the 1 MB editor limit.');
  }

  const content = await fs.readFile(safe.absolutePath, 'utf8');
  return { path: safe.relativePath, content, size: stat.size };
}

export async function writeWorkspaceFile(
  sessionId: string,
  filePath: string,
  content: string
): Promise<{ path: string; size: number }> {
  const session = await ensureSession(sessionId);
  const safe = resolveSafeWorkspacePath(session.workspaceDir, filePath);
  if (!safe.ok) throw new Error(safe.error);

  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > MAX_WORKSPACE_FILE_BYTES) {
    throw new Error('File content exceeds the 1 MB limit.');
  }

  const okReal = await verifyNoSymlinkEscape(session.workspaceDir, safe.absolutePath);
  if (!okReal) throw new Error('Path resolves outside the workspace.');

  await fs.mkdir(path.dirname(safe.absolutePath), { recursive: true });
  await fs.writeFile(safe.absolutePath, content, 'utf8');
  return { path: safe.relativePath, size: bytes };
}

export async function deleteWorkspaceEntry(
  sessionId: string,
  targetPath: string
): Promise<{ path: string; deleted: true }> {
  const session = await ensureSession(sessionId);
  const safe = resolveSafeWorkspacePath(session.workspaceDir, targetPath);
  if (!safe.ok) throw new Error(safe.error);

  const okReal = await verifyNoSymlinkEscape(session.workspaceDir, safe.absolutePath);
  if (!okReal) throw new Error('Path resolves outside the workspace.');

  await fs.rm(safe.absolutePath, { recursive: true, force: true });
  return { path: safe.relativePath, deleted: true };
}

async function resolveAssetFile(
  rootDir: string,
  candidatePath: string,
  options?: { allowSpaFallback?: boolean; spaEntryFile?: string }
): Promise<{ ok: true; absolutePath: string; relativePath: string } | { ok: false; status: number }> {
  const tryCandidates: string[] = [candidatePath];
  if (!path.extname(candidatePath)) {
    tryCandidates.push(path.join(candidatePath, 'index.html'));
    tryCandidates.push(`${candidatePath}.html`);
  }

  for (const candidate of tryCandidates) {
    const okReal = await verifyNoSymlinkEscape(rootDir, candidate);
    if (!okReal) continue;
    try {
      const stat = await fs.stat(candidate);
      if (stat.isDirectory()) {
        const idx = path.join(candidate, 'index.html');
        if (await verifyNoSymlinkEscape(rootDir, idx)) {
          const idxStat = await fs.stat(idx);
          if (idxStat.isFile()) {
            return {
              ok: true,
              absolutePath: idx,
              relativePath: path.relative(rootDir, idx).replace(/\\/g, '/'),
            };
          }
        }
        continue;
      }
      if (stat.isFile()) {
        return {
          ok: true,
          absolutePath: candidate,
          relativePath: path.relative(rootDir, candidate).replace(/\\/g, '/'),
        };
      }
    } catch {
      // try next candidate
    }
  }

  if (options?.allowSpaFallback && !path.extname(candidatePath)) {
    const normalizedRoot = path.resolve(rootDir);
    const entry = path.resolve(normalizedRoot, options.spaEntryFile || 'index.html');
    if (
      entry.startsWith(normalizedRoot + path.sep) &&
      (await verifyNoSymlinkEscape(normalizedRoot, entry))
    ) {
      try {
        const entryStat = await fs.stat(entry);
        if (entryStat.isFile()) {
          return {
            ok: true,
            absolutePath: entry,
            relativePath: path.relative(rootDir, entry).replace(/\\/g, '/'),
          };
        }
      } catch {
        // fall through to 404
      }
    }
  }

  return { ok: false, status: 404 };
}

export async function readWorkspaceRawAsset(
  sessionId: string,
  assetPath: string
): Promise<
  | { ok: true; data: Buffer; contentType: string; resolvedPath: string }
  | { ok: false; status: number }
> {
  const clean = sanitizeSessionId(sessionId);
  if (!clean) return { ok: false, status: 400 };
  const session = await ensureSession(clean);
  const normalizedAsset = assetPath.trim() || 'index.html';
  const safe = resolveSafeWorkspacePath(session.workspaceDir, normalizedAsset);
  if (!safe.ok) return { ok: false, status: 400 };

  const okReal = await verifyNoSymlinkEscape(session.workspaceDir, safe.absolutePath);
  if (!okReal) return { ok: false, status: 403 };

  const resolved = await resolveAssetFile(session.workspaceDir, safe.absolutePath, {
    allowSpaFallback: true,
    spaEntryFile: 'index.html',
  });
  if (!resolved.ok) return resolved;

  try {
    const finalStat = await fs.stat(resolved.absolutePath);
    if (finalStat.size > MAX_PUBLISHED_TOTAL_BYTES) return { ok: false, status: 413 };
    const data = await fs.readFile(resolved.absolutePath);
    return {
      ok: true,
      data,
      contentType: inferMimeType(resolved.absolutePath),
      resolvedPath: resolved.relativePath,
    };
  } catch {
    return { ok: false, status: 404 };
  }
}

export async function executeInSession(
  sessionId: string,
  rawCommand: string
): Promise<TerminalExecResult> {
  const session = await ensureSession(sessionId);
  const check = validateTerminalCommand(rawCommand);
  if (!check.ok) {
    return {
      ok: false,
      exitCode: 126,
      stdout: '',
      stderr: check.error,
      durationMs: 0,
      backend: session.backend,
      blocked: true,
    };
  }

  const start = Date.now();
  const timeoutMs = 15_000;

  if (session.backend === 'docker') {
    try {
      const { stdout, stderr } = await execFileAsync(
        'docker',
        ['exec', '-w', '/workspace', session.containerName, 'sh', '-c', check.command],
        { timeout: timeoutMs, maxBuffer: 512 * 1024 }
      );
      return {
        ok: true,
        exitCode: 0,
        stdout: truncateOutput(stdout),
        stderr: truncateOutput(stderr),
        durationMs: Date.now() - start,
        backend: 'docker',
      };
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      return {
        ok: false,
        exitCode: typeof e.code === 'number' ? e.code : 1,
        stdout: truncateOutput(e.stdout || ''),
        stderr: truncateOutput(e.stderr || e.message || 'Command failed.'),
        durationMs: Date.now() - start,
        backend: 'docker',
      };
    }
  }

  const tmpDir = path.join(session.workspaceDir, 'tmp');
  await fs.mkdir(tmpDir, { recursive: true });
  const safeEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    PATH: '/usr/local/bin:/usr/bin:/bin',
    HOME: session.workspaceDir,
    TMPDIR: tmpDir,
    PWD: session.workspaceDir,
    TERM: 'xterm-256color',
    LANG: 'C.UTF-8',
  };

  try {
    const { stdout, stderr } = await execFileAsync('/bin/sh', ['-c', check.command], {
      cwd: session.workspaceDir,
      env: safeEnv,
      timeout: timeoutMs,
      maxBuffer: 512 * 1024,
    });
    return {
      ok: true,
      exitCode: 0,
      stdout: truncateOutput(stdout),
      stderr: truncateOutput(stderr),
      durationMs: Date.now() - start,
      backend: 'sandbox',
    };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: truncateOutput(e.stdout || ''),
      stderr: truncateOutput(e.stderr || e.message || 'Command failed.'),
      durationMs: Date.now() - start,
      backend: 'sandbox',
    };
  }
}

async function copyDirectorySafe(
  srcDir: string,
  destDir: string,
  rootSrc: string,
  counters: { files: number; bytes: number }
): Promise<void> {
  await fs.mkdir(destDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'tmp') continue;
    if (entry.isSymbolicLink()) continue;

    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    const safeReal = await verifyNoSymlinkEscape(rootSrc, srcPath);
    if (!safeReal) continue;

    if (entry.isDirectory()) {
      await copyDirectorySafe(srcPath, destPath, rootSrc, counters);
    } else if (entry.isFile()) {
      if (counters.files >= MAX_PUBLISHED_FILES) {
        throw new Error(`Published site exceeds the ${MAX_PUBLISHED_FILES} file limit.`);
      }
      const stat = await fs.stat(srcPath);
      if (counters.bytes + stat.size > MAX_PUBLISHED_TOTAL_BYTES) {
        throw new Error('Published site exceeds the 15 MB total size limit.');
      }
      await fs.copyFile(srcPath, destPath);
      counters.files += 1;
      counters.bytes += stat.size;
    }
  }
}

export async function publishSessionToDomain(params: {
  sessionId: string;
  domain: string;
  sourceSubdir?: string;
}): Promise<{ ok: true; record: PublishedAppRecord; republished: boolean } | { ok: false; error: string }> {
  const domainCheck = normalizePublishDomain(params.domain);
  if (!domainCheck.ok) {
    return { ok: false, error: domainCheck.error };
  }

  const session = await ensureSession(params.sessionId);
  const sub = (params.sourceSubdir || '').trim();
  const srcCheck = resolveSafeWorkspacePath(session.workspaceDir, sub, { allowRoot: true });
  if (!srcCheck.ok) {
    return { ok: false, error: srcCheck.error };
  }

  const srcRealOk = await verifyNoSymlinkEscape(session.workspaceDir, srcCheck.absolutePath);
  if (!srcRealOk) {
    return { ok: false, error: 'Source directory escapes the session workspace.' };
  }

  let sourceDir = srcCheck.absolutePath;
  if (!sub) {
    const hasRootIndex = await fs
      .access(path.join(sourceDir, 'index.html'))
      .then(() => true)
      .catch(() => false);
    if (!hasRootIndex) {
      for (const candidateDir of ['dist', 'build', 'out', 'public']) {
        const candidatePath = path.join(sourceDir, candidateDir);
        const hasIndex = await fs
          .access(path.join(candidatePath, 'index.html'))
          .then(() => true)
          .catch(() => false);
        if (hasIndex) {
          sourceDir = candidatePath;
          break;
        }
      }
    }
  }

  await fs.mkdir(PUBLISHED_ROOT, { recursive: true });
  const targetDir = path.resolve(PUBLISHED_ROOT, domainCheck.domain);
  if (!targetDir.startsWith(PUBLISHED_ROOT + path.sep)) {
    return { ok: false, error: 'Invalid target domain path.' };
  }

  const republished = await fs
    .access(targetDir)
    .then(() => true)
    .catch(() => false);

  const stageDir = path.resolve(PUBLISHED_ROOT, `.stage-${randomUUID().slice(0, 8)}`);
  try {
    const counters = { files: 0, bytes: 0 };
    await copyDirectorySafe(sourceDir, stageDir, session.workspaceDir, counters);
    if (counters.files === 0) {
      await fs.rm(stageDir, { recursive: true, force: true });
      return { ok: false, error: 'Workspace has no files to publish.' };
    }

    const hasIndexHtml = await fs
      .access(path.join(stageDir, 'index.html'))
      .then(() => true)
      .catch(() => false);

    let entryFile = 'index.html';
    let hasAnyHtml = hasIndexHtml;
    if (!hasIndexHtml) {
      const topFiles = await fs.readdir(stageDir);
      const firstHtml = topFiles.find((f) => f.toLowerCase().endsWith('.html'));
      if (firstHtml) {
        entryFile = firstHtml;
        hasAnyHtml = true;
      }
    }

    const record: PublishedAppRecord = {
      domain: domainCheck.domain,
      url: `/apps/public/${domainCheck.domain}`,
      publishedAt: Date.now(),
      fileCount: counters.files,
      totalBytes: counters.bytes,
      hasIndexHtml: hasAnyHtml,
      sourceSessionId: session.sessionId,
      entryFile,
    };

    await fs.writeFile(
      path.join(stageDir, '.freerouter-meta.json'),
      JSON.stringify(record, null, 2),
      'utf8'
    );

    const backupDir = path.resolve(PUBLISHED_ROOT, `.backup-${randomUUID().slice(0, 8)}`);
    let backedUp = false;
    try {
      if (republished) {
        await fs.rename(targetDir, backupDir);
        backedUp = true;
      }
      await fs.rename(stageDir, targetDir);
      if (backedUp) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {});
      }
    } catch (swapErr) {
      if (backedUp) {
        await fs.rename(backupDir, targetDir).catch(() => {});
      }
      throw swapErr;
    }

    return { ok: true, record, republished };
  } catch (err) {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to publish site.',
    };
  }
}

export async function listPublishedApps(): Promise<PublishedAppRecord[]> {
  try {
    await fs.mkdir(PUBLISHED_ROOT, { recursive: true });
    const entries = await fs.readdir(PUBLISHED_ROOT, { withFileTypes: true });
    const records: PublishedAppRecord[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const metaPath = path.join(PUBLISHED_ROOT, entry.name, '.freerouter-meta.json');
      try {
        const raw = await fs.readFile(metaPath, 'utf8');
        const parsed = JSON.parse(raw) as PublishedAppRecord;
        if (parsed && typeof parsed.domain === 'string') {
          records.push(parsed);
        }
      } catch {
        // skip incomplete folder
      }
    }
    return records.sort((a, b) => (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0));
  } catch {
    return [];
  }
}

export async function readPublishedAppAsset(
  rawDomain: string,
  rawAssetPath = ''
): Promise<
  | { ok: true; data: Buffer; contentType: string; resolvedPath: string }
  | { ok: false; status: number }
> {
  const domainCheck = normalizePublishDomain(rawDomain);
  if (!domainCheck.ok) return { ok: false, status: 400 };

  const siteDir = path.resolve(PUBLISHED_ROOT, domainCheck.domain);
  if (!siteDir.startsWith(PUBLISHED_ROOT + path.sep)) {
    return { ok: false, status: 400 };
  }

  let siteExists = false;
  try {
    const stat = await fs.stat(siteDir);
    siteExists = stat.isDirectory();
  } catch {
    siteExists = false;
  }
  if (!siteExists) return { ok: false, status: 404 };

  if (rawAssetPath.includes('.freerouter-meta.json')) {
    return { ok: false, status: 404 };
  }

  let entryFile = 'index.html';
  try {
    const meta = JSON.parse(
      await fs.readFile(path.join(siteDir, '.freerouter-meta.json'), 'utf8')
    ) as Partial<PublishedAppRecord>;
    if (typeof meta.entryFile === 'string' && meta.entryFile.trim()) {
      const safeEntry = resolveSafeWorkspacePath(siteDir, meta.entryFile);
      if (safeEntry.ok && !safeEntry.relativePath.includes('.freerouter-meta.json')) {
        entryFile = safeEntry.relativePath;
      }
    }
  } catch {
    entryFile = 'index.html';
  }

  const assetToRead = rawAssetPath.trim().replace(/^\/+/, '') || entryFile;
  const safe = resolveSafeWorkspacePath(siteDir, assetToRead);
  if (!safe.ok) return { ok: false, status: 400 };

  const okReal = await verifyNoSymlinkEscape(siteDir, safe.absolutePath);
  if (!okReal) return { ok: false, status: 403 };

  const resolved = await resolveAssetFile(siteDir, safe.absolutePath, {
    allowSpaFallback: true,
    spaEntryFile: entryFile,
  });
  if (!resolved.ok) return resolved;

  if (resolved.relativePath.includes('.freerouter-meta.json')) {
    return { ok: false, status: 404 };
  }

  try {
    const finalStat = await fs.stat(resolved.absolutePath);
    if (finalStat.size > MAX_PUBLISHED_TOTAL_BYTES) return { ok: false, status: 413 };
    const data = await fs.readFile(resolved.absolutePath);
    return {
      ok: true,
      data,
      contentType: inferMimeType(resolved.absolutePath),
      resolvedPath: resolved.relativePath,
    };
  } catch {
    return { ok: false, status: 404 };
  }
}
