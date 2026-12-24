import path from 'node:path';

export const MAX_WORKSPACE_FILE_BYTES = 1024 * 1024;
export const MAX_PUBLISHED_FILES = 200;
export const MAX_PUBLISHED_TOTAL_BYTES = 15 * 1024 * 1024;
export const MAX_TERMINAL_OUTPUT_CHARS = 32_000;

const SESSION_ID_REGEX = /^[a-f0-9][a-f0-9-]{7,63}$/;
const DOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?$/;

const BLOCKED_COMMAND_PATTERNS: RegExp[] = [
  /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/(\s|$|\*)/i,
  /\bmkfs(\.[a-z0-9]+)?\b/i,
  /\bdd\s+if=/i,
  /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;/,
  /\bshutdown\b|\breboot\b|\bpoweroff\b|\bhalt\b/i,
  /\bmount\b|\bumount\b/i,
  /\biptables\b|\bip6tables\b/i,
  /\bsudo\b|\bsu\s+-/i,
  /\bprintenv\b|\benv\b\s*$/i,
  /\/proc\/self\/environ/i,
  /\/etc\/shadow\b/i,
  /docker\.sock/i,
  /\bcurl\b[^|;\n]*\|\s*(sh|bash|zsh)\b/i,
  /\bwget\b[^|;\n]*\|\s*(sh|bash|zsh)\b/i,
];

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.map': 'application/json; charset=utf-8',
};

export function sanitizeSessionId(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!SESSION_ID_REGEX.test(clean)) return null;
  return clean;
}

export function normalizePublishDomain(
  raw: string
): { ok: true; domain: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Domain is required.' };
  }
  const stripped = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/\.+$/, '');

  if (!stripped || stripped.length < 2 || stripped.length > 63) {
    return { ok: false, error: 'Domain must be between 2 and 63 characters.' };
  }
  if (stripped.includes('..')) {
    return { ok: false, error: 'Domain cannot contain consecutive dots.' };
  }
  if (!DOMAIN_REGEX.test(stripped)) {
    return {
      ok: false,
      error: 'Domain may only contain lowercase letters, numbers, dots, and hyphens.',
    };
  }
  if (stripped === 'api' || stripped === 'admin' || stripped === 'public') {
    return { ok: false, error: `"${stripped}" is a reserved domain name.` };
  }
  return { ok: true, domain: stripped };
}

export function resolveSafeWorkspacePath(
  rootDir: string,
  userPath: string,
  options?: { allowRoot?: boolean }
): { ok: true; relativePath: string; absolutePath: string } | { ok: false; error: string } {
  const allowRoot = Boolean(options?.allowRoot);
  if (typeof userPath !== 'string') {
    return { ok: false, error: 'Path must be a string.' };
  }
  if (userPath.includes('\0')) {
    return { ok: false, error: 'Path contains invalid null byte.' };
  }

  const trimmed = userPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!trimmed || trimmed === '.') {
    if (allowRoot) {
      return { ok: true, relativePath: '', absolutePath: path.resolve(rootDir) };
    }
    return { ok: false, error: 'File path cannot be empty.' };
  }

  const normalizedRoot = path.resolve(rootDir);
  const resolved = path.resolve(normalizedRoot, trimmed);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
    return { ok: false, error: 'Path escapes the session workspace.' };
  }

  const rel = path.relative(normalizedRoot, resolved).replace(/\\/g, '/');
  if (!rel && !allowRoot) {
    return { ok: false, error: 'Target must reference a path inside the workspace.' };
  }

  return { ok: true, relativePath: rel, absolutePath: resolved };
}

export function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function detectLanguageFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, '');
  if (!ext) return 'plaintext';
  const map: Record<string, string> = {
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    html: 'xml',
    htm: 'xml',
    svg: 'xml',
    xml: 'xml',
    css: 'css',
    json: 'json',
    md: 'markdown',
    sh: 'bash',
    bash: 'bash',
    yml: 'yaml',
    yaml: 'yaml',
    sql: 'sql',
    go: 'go',
    rs: 'rust',
    java: 'java',
    c: 'c',
    cpp: 'cpp',
    h: 'c',
    txt: 'plaintext',
  };
  return map[ext] ?? 'plaintext';
}

export function validateTerminalCommand(
  raw: string
): { ok: true; command: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Command must be a string.' };
  }
  const command = raw.trim();
  if (!command) {
    return { ok: false, error: 'Command cannot be empty.' };
  }
  if (command.length > 2000) {
    return { ok: false, error: 'Command exceeds 2,000 character limit.' };
  }
  if (command.includes('\0')) {
    return { ok: false, error: 'Command contains invalid control characters.' };
  }
  for (const pattern of BLOCKED_COMMAND_PATTERNS) {
    if (pattern.test(command)) {
      return { ok: false, error: 'Command blocked by container security policy.' };
    }
  }
  return { ok: true, command };
}

export function truncateOutput(text: string, limit = MAX_TERMINAL_OUTPUT_CHARS): string {
  if (text.length <= limit) return text;
  const omitted = text.length - limit;
  return `${text.slice(0, limit)}\n… [${omitted} characters truncated]`;
}
