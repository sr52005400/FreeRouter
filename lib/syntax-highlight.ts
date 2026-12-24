import { common, createLowlight } from 'lowlight';

const lowlight = createLowlight(common);

export type HighlightNode =
  | { type: 'text'; value: string }
  | { type: 'element'; className: string[]; children: HighlightNode[] };

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  python3: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  html: 'xml',
  htm: 'xml',
  svg: 'xml',
  yml: 'yaml',
  md: 'markdown',
  jsonc: 'json',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  txt: 'plaintext',
  text: 'plaintext',
  plain: 'plaintext',
};

export function detectLanguageFromPath(filePath: string): string {
  const clean = filePath.trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  const lastSlash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  if (lastDot === -1 || lastDot < lastSlash) return 'plaintext';
  const ext = clean.slice(lastDot + 1);
  return normalizeCodeLanguage(ext);
}

export function normalizeCodeLanguage(raw?: string): string {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return 'plaintext';
  const mapped = LANGUAGE_ALIASES[clean] ?? clean;
  return lowlight.registered(mapped) ? mapped : 'plaintext';
}

type HastChild = {
  type?: string;
  value?: string;
  properties?: { className?: string[] | string };
  children?: HastChild[];
};

function convertHastChildren(children: HastChild[] | undefined): HighlightNode[] {
  if (!Array.isArray(children)) return [];
  const out: HighlightNode[] = [];
  for (const child of children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      out.push({ type: 'text', value: child.value });
    } else if (child.type === 'element') {
      const rawClass = child.properties?.className;
      const className = Array.isArray(rawClass)
        ? rawClass.filter((c): c is string => typeof c === 'string')
        : typeof rawClass === 'string'
          ? rawClass.split(/\s+/).filter(Boolean)
          : [];
      out.push({
        type: 'element',
        className,
        children: convertHastChildren(child.children),
      });
    }
  }
  return out;
}

export function highlightCodeToNodes(code: string, rawLanguage?: string): {
  language: string;
  nodes: HighlightNode[];
} {
  const normalized = normalizeCodeLanguage(rawLanguage);
  if (!code) {
    return { language: normalized, nodes: [] };
  }

  try {
    const tree =
      normalized !== 'plaintext'
        ? lowlight.highlight(normalized, code)
        : code.length < 4000
          ? lowlight.highlightAuto(code)
          : null;

    if (!tree) {
      return { language: 'plaintext', nodes: [{ type: 'text', value: code }] };
    }

    const detected =
      normalized !== 'plaintext'
        ? normalized
        : (tree.data?.language as string | undefined) || 'plaintext';

    return {
      language: detected,
      nodes: convertHastChildren(tree.children as HastChild[]),
    };
  } catch {
    return { language: 'plaintext', nodes: [{ type: 'text', value: code }] };
  }
}
