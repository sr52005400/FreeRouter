export const CREATOR_EMAIL = 'barcasouhail284@gmail.com';
export const UPDATE_MODEL_ID = 'gpt-6.1-terra';
export const GITHUB_OWNER = 'sr52005400';
export const GITHUB_REPO = 'FreeRouter';
export const MAX_SUGGESTION_CHARS = 4000;
export const MIN_SUGGESTION_CHARS = 20;
export const MIN_MEANINGFUL_WORDS = 4;
export const MAX_STAGED_FILES = 8;
export const MAX_FILE_CONTENT_BYTES = 256 * 1024;

export interface RuleCheckResult {
  not_vague: { passed: boolean; reason: string };
  serious: { passed: boolean; reason: string };
  lossless: { passed: boolean; reason: string };
}

export interface UpdateEvaluationResult {
  allowed: boolean;
  bypassed: boolean;
  rules: RuleCheckResult;
  summary: string;
}

export interface StagedFileChange {
  path: string;
  content: string;
  summary: string;
}

export interface AgentStepLog {
  id: string;
  tool: string;
  detail: string;
  outcome: 'ok' | 'blocked' | 'info' | 'error';
  timestamp: number;
}

export interface SuggestUpdateResponse {
  status: 'pr_created' | 'rejected_rules' | 'no_changes' | 'unavailable';
  version: string;
  model: string;
  repository: string;
  bypassCreator: boolean;
  rules: RuleCheckResult;
  summary: string;
  prUrl?: string;
  prNumber?: number;
  branch?: string;
  changedFiles?: Array<{ path: string; summary: string; bytes: number }>;
  steps?: AgentStepLog[];
  error?: string;
}

export function isCreatorAccount(
  user: { email: string | null; emailVerified: boolean } | null | undefined
): boolean {
  if (!user || !user.emailVerified || !user.email) {
    return false;
  }
  return user.email.trim().toLowerCase() === CREATOR_EMAIL.toLowerCase();
}

export function normalizeSuggestionText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

const VAGUE_PHRASES = [
  /^(make it better|improve( it| app| ui)?|fix( it| bugs?| stuff| things?)?|update( it| ui| app)?|do something|change( it| something| stuff)?|add features?|optimize|help|test|hi|hello|yo|pls|please)[\s.!?]*$/i,
];

const NON_SERIOUS_PATTERNS = [
  /\b(rickroll|fart|poop|meme|shitpost|troll|prank|joke|lol+|lmao+|bruh+|uwu|skibidi|gyatt|banana\s+mode|dick|cock|fuck|shit|bitch|asshole)\b/i,
  /(.)\1{7,}/,
  /^[^a-zA-Z0-9]*$/,
  /\b(hack\s+(users|keys|vault|github)|steal\s+(api\s+)?keys|expose\s+(all\s+)?keys|leak\s+secrets)\b/i,
];

const DESTRUCTIVE_LOSSY_PATTERNS = [
  /\b(delete|remove|wipe|drop|destroy|purge|erase|nuke|scrap|clear)\s+(all|every|the\s+entire|everything|database|db|providers?|keys?|key\s+vault|auth|authentication|encryption|aes|security|ssrf|api\/v1|endpoints?|changelog|docs|playground|models|tests?)\b/i,
  /\b(disable|bypass|turn\s+off)\s+(encryption|auth|authentication|security|ssrf|tos|verification|rate\s+limit(s)?\s+checks?|validation)\b/i,
  /\b(rewrite|start)\s+(from\s+scratch|over)\b/i,
  /\b(replace\s+everything|remove\s+all\s+features|break\s+backwards?\s+compatibility)\b/i,
  /\b(store\s+(api\s+)?keys?\s+in\s+plaintext|plaintext\s+keys)\b/i,
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'more',
  'into',
  'make',
  'just',
  'very',
  'some',
  'good',
  'nice',
  'cool',
  'stuff',
  'thing',
  'things',
  'please',
  'could',
  'would',
  'should',
  'want',
  'need',
  'about',
  'better',
  'really',
]);

export function countMeaningfulWords(text: string): number {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9/_-]+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return new Set(words).size;
}

export function evaluateSuggestionRulesLocal(
  rawSuggestion: string,
  options?: { isCreator?: boolean }
): UpdateEvaluationResult {
  const text = normalizeSuggestionText(rawSuggestion);
  const bypassed = Boolean(options?.isCreator);

  if (!text) {
    return {
      allowed: false,
      bypassed,
      rules: {
        not_vague: { passed: false, reason: 'Please describe the update you want to make.' },
        serious: { passed: false, reason: 'A substantive update description is required.' },
        lossless: { passed: false, reason: 'Cannot evaluate an empty suggestion.' },
      },
      summary: 'Update suggestion cannot be empty.',
    };
  }

  if (text.length > MAX_SUGGESTION_CHARS) {
    return {
      allowed: false,
      bypassed,
      rules: {
        not_vague: { passed: false, reason: `Keep suggestions under ${MAX_SUGGESTION_CHARS} characters.` },
        serious: { passed: true, reason: 'Submission exceeded maximum length limit.' },
        lossless: { passed: true, reason: 'No destructive intent detected.' },
      },
      summary: `Suggestion exceeds the ${MAX_SUGGESTION_CHARS}-character limit.`,
    };
  }

  if (bypassed) {
    return {
      allowed: true,
      bypassed: true,
      rules: {
        not_vague: { passed: true, reason: 'Bypassed for verified project creator account.' },
        serious: { passed: true, reason: 'Bypassed for verified project creator account.' },
        lossless: { passed: true, reason: 'Bypassed for verified project creator account.' },
      },
      summary: 'Creator bypass active for verified owner account.',
    };
  }

  const meaningfulCount = countMeaningfulWords(text);
  const isVaguePhrase = VAGUE_PHRASES.some((re) => re.test(text));
  const notVaguePassed = !isVaguePhrase && text.length >= MIN_SUGGESTION_CHARS && meaningfulCount >= MIN_MEANINGFUL_WORDS;
  const notVagueReason = notVaguePassed
    ? 'Names a concrete scope and actionable change.'
    : isVaguePhrase
      ? 'Too generic — specify which view, endpoint, or behavior to change and how.'
      : `Add more detail (at least ${MIN_SUGGESTION_CHARS} characters and ${MIN_MEANINGFUL_WORDS} specific terms).`;

  const isNonSerious = NON_SERIOUS_PATTERNS.some((re) => re.test(text));
  const seriousPassed = !isNonSerious;
  const seriousReason = seriousPassed
    ? 'Appears to be a genuine engineering or product improvement.'
    : 'Must be a serious, constructive product or engineering suggestion.';

  const isLossy = DESTRUCTIVE_LOSSY_PATTERNS.some((re) => re.test(text));
  const losslessPassed = !isLossy;
  const losslessReason = losslessPassed
    ? 'Preserves existing features, API contracts, data, and security safeguards.'
    : 'Appears destructive — updates must preserve existing data, security, and API compatibility.';

  const allowed = notVaguePassed && seriousPassed && losslessPassed;
  const failedLabels: string[] = [];
  if (!notVaguePassed) failedLabels.push('not vague');
  if (!seriousPassed) failedLabels.push('serious');
  if (!losslessPassed) failedLabels.push('lossless');

  return {
    allowed,
    bypassed: false,
    rules: {
      not_vague: { passed: notVaguePassed, reason: notVagueReason },
      serious: { passed: seriousPassed, reason: seriousReason },
      lossless: { passed: losslessPassed, reason: losslessReason },
    },
    summary: allowed
      ? 'Passed initial rule checks (not vague, serious, lossless).'
      : `Rejected: suggestion did not satisfy ${failedLabels.join(', ')}.`,
  };
}

export function parseGatekeeperDecision(rawText: string): UpdateEvaluationResult | null {
  if (!rawText || typeof rawText !== 'string') return null;

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as {
      not_vague?: { passed?: unknown; reason?: unknown } | boolean;
      serious?: { passed?: unknown; reason?: unknown } | boolean;
      lossless?: { passed?: unknown; reason?: unknown } | boolean;
      summary?: unknown;
    };

    const readRule = (
      field: { passed?: unknown; reason?: unknown } | boolean | undefined,
      fallbackPass: string,
      fallbackFail: string
    ) => {
      if (typeof field === 'boolean') {
        return { passed: field, reason: field ? fallbackPass : fallbackFail };
      }
      if (field && typeof field === 'object' && typeof field.passed === 'boolean') {
        const reason =
          typeof field.reason === 'string' && field.reason.trim().length > 0
            ? field.reason.trim().slice(0, 220)
            : field.passed
              ? fallbackPass
              : fallbackFail;
        return { passed: field.passed, reason };
      }
      return null;
    };

    const not_vague = readRule(
      parsed.not_vague,
      'Specific and actionable.',
      'Too vague to implement safely.'
    );
    const serious = readRule(
      parsed.serious,
      'Constructive and serious request.',
      'Does not appear to be a serious update request.'
    );
    const lossless = readRule(
      parsed.lossless,
      'Preserves existing functionality, data, and security.',
      'Could break existing data, endpoints, or security guarantees.'
    );

    if (!not_vague || !serious || !lossless) {
      return null;
    }

    const allowed = not_vague.passed && serious.passed && lossless.passed;
    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim().length > 0
        ? parsed.summary.trim().slice(0, 280)
        : allowed
          ? 'Approved by gpt-6.1-terra gatekeeper.'
          : 'Rejected by gpt-6.1-terra gatekeeper.';

    return {
      allowed,
      bypassed: false,
      rules: { not_vague, serious, lossless },
      summary,
    };
  } catch {
    return null;
  }
}

const BLOCKED_PATH_PREFIXES = ['.git/', 'node_modules/', '.next/', '.next-dev/', '.aistudio/'];
const BLOCKED_EXACT_PATHS = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  'bun.lock',
  'bun.lockb',
  'package-lock.json',
  'firebase-applet-config.json',
]);

export function sanitizeRepoPath(rawPath: string): { ok: true; path: string } | { ok: false; error: string } {
  if (typeof rawPath !== 'string') {
    return { ok: false, error: 'File path must be a string.' };
  }
  if (/[\u0000-\u001F\u007F\\]/.test(rawPath)) {
    return { ok: false, error: 'File path contains invalid characters.' };
  }

  let normalized = rawPath.trim().replace(/^\/+/, '');
  normalized = normalized.replace(/\/{2,}/g, '/');

  if (!normalized || normalized.length > 220) {
    return { ok: false, error: 'File path is empty or too long.' };
  }

  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return { ok: false, error: 'Path traversal segments are not allowed.' };
  }

  for (const prefix of BLOCKED_PATH_PREFIXES) {
    if (normalized.startsWith(prefix)) {
      return { ok: false, error: `Modifying ${prefix} is blocked.` };
    }
  }

  if (BLOCKED_EXACT_PATHS.has(normalized) || normalized.startsWith('.env.')) {
    return { ok: false, error: `Modifying ${normalized} is protected.` };
  }

  return { ok: true, path: normalized };
}

export function containsPotentialSecret(content: string): boolean {
  return (
    /\bghp_[A-Za-z0-9]{20,}\b/.test(content) ||
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/.test(content) ||
    /\bsk-[A-Za-z0-9_-]{24,}\b/.test(content) ||
    /\bAIza[0-9A-Za-z_-]{30,}\b/.test(content) ||
    /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)
  );
}

export function validateStagedFileChange(
  existingCount: number,
  change: { path: string; content: string; summary: string },
  isUpdatingExistingPath: boolean
): { ok: true; value: StagedFileChange } | { ok: false; error: string } {
  const pathCheck = sanitizeRepoPath(change.path);
  if (!pathCheck.ok) {
    return pathCheck;
  }

  if (!isUpdatingExistingPath && existingCount >= MAX_STAGED_FILES) {
    return { ok: false, error: `Maximum ${MAX_STAGED_FILES} files can be modified per autonomous update.` };
  }

  if (typeof change.content !== 'string') {
    return { ok: false, error: 'File content must be a string.' };
  }

  const byteSize = Buffer.byteLength(change.content, 'utf8');
  if (byteSize > MAX_FILE_CONTENT_BYTES) {
    return { ok: false, error: `File ${pathCheck.path} exceeds ${MAX_FILE_CONTENT_BYTES} bytes.` };
  }

  if (containsPotentialSecret(change.content)) {
    return { ok: false, error: 'Refusing to stage content that appears to contain a secret or private key.' };
  }

  const summary = normalizeSuggestionText(change.summary || `Update ${pathCheck.path}`).slice(0, 180);
  return {
    ok: true,
    value: {
      path: pathCheck.path,
      content: change.content,
      summary: summary || `Update ${pathCheck.path}`,
    },
  };
}

export function buildGitHubBranchName(suggestion: string, nowMs = Date.now()): string {
  const slug = suggestion
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'update';
  const stamp = Math.floor(nowMs / 1000).toString(36);
  return `freerouter-update/${stamp}-${slug}`;
}
