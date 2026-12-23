'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import type { BeforeMount, OnMount } from '@monaco-editor/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Moon,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  CODE_PLACEHOLDERS,
  MAX_CODE_ADAPTER_BYTES,
  SUGGESTED_CODE_PACKAGES,
  analyzeCodeAdapterSource,
} from '@/lib/code-adapter-meta';

type MonacoInstance = Parameters<BeforeMount>[0];
type EditorInstance = Parameters<OnMount>[0];

const MonacoEditor = dynamic(() => import('@monaco-editor/react').then((mod) => mod.default), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full min-h-[220px] flex items-center justify-center bg-slate-50 text-xs font-mono text-slate-500">
      Loading Monaco editor...
    </div>
  ),
});

export interface CodeAdapterEditorHandle {
  insertText: (text: string) => void;
  format: () => void;
  focus: () => void;
}

export interface CodeAdapterEditorProps {
  id?: string;
  labelledBy?: string;
  value: string;
  onChange: (value: string) => void;
  height?: string | number;
  ariaLabel?: string;
  readOnly?: boolean;
  defaultTheme?: 'vs' | 'vs-dark';
}

const MARKER_OWNER = 'freerouter-npm-adapter';

const PLACEHOLDER_TYPE_DEFS = `
interface FreeRouterMessage {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool';
  content: string | Array<{ type: string; text?: string; [key: string]: unknown }> | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface FreeRouterTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

/** Resolved upstream model ID string. */
declare const $model: string;
/** OpenAI-format messages array. */
declare const $prompt: FreeRouterMessage[];
/** Single direct prompt string (derived from input/prompt or latest user message). */
declare const $input: string;
/** OpenAI-format tools array. */
declare const $tools: FreeRouterTool[];
/** OpenAI tool_choice setting when provided. */
declare const $toolChoice: string | Record<string, unknown> | undefined;
/** Joined system/developer instructions string. */
declare const $system: string;
/** Sampling temperature when provided. */
declare const $temperature: number | undefined;
/** Maximum output tokens when provided. */
declare const $maxTokens: number | undefined;
/** Top-p sampling value when provided. */
declare const $topP: number | undefined;
/** Whether the caller requested streaming output. */
declare const $stream: boolean;
/** Reasoning effort level when provided. */
declare const $reasoningEffort: string | undefined;
/** Structured output / response_format setting when provided. */
declare const $responseFormat: Record<string, unknown> | undefined;
/** Stop sequence(s) when provided. */
declare const $stop: string | string[] | undefined;
/** Deterministic seed when provided. */
declare const $seed: number | undefined;
/** Decrypted provider API key injected in server RAM only. */
declare const $apiKey: string;
/** Optional provider Base URL (empty string if omitted). */
declare const $baseUrl: string;
/** Copy of the OpenAI-format request payload. */
declare const $body: Record<string, unknown>;
/** SSRF-safe fetch wrapper that blocks private hosts and redirects. */
declare const $fetch: typeof fetch;

declare module '@google/genai' {
  export class GoogleGenAI {
    constructor(options: { apiKey?: string });
    models: {
      generateContent(params: {
        model: string;
        contents: unknown;
        config?: Record<string, unknown>;
      }): Promise<{ text?: string; [key: string]: unknown }>;
      generateContentStream(params: {
        model: string;
        contents: unknown;
        config?: Record<string, unknown>;
      }): AsyncIterable<{ text?: string; [key: string]: unknown }>;
    };
  }
}

declare module '@ai-sdk/openai' {
  export function createOpenAI(options?: {
    apiKey?: string;
    baseURL?: string;
    fetch?: typeof fetch;
    headers?: Record<string, string>;
  }): {
    (modelId: string): unknown;
    chat(modelId: string): unknown;
    responses(modelId: string): unknown;
  };
}

declare module 'ai' {
  export function generateText(params: Record<string, unknown>): Promise<{
    text: string;
    toolCalls?: unknown[];
    finishReason?: string;
    [key: string]: unknown;
  }>;
  export function streamText(params: Record<string, unknown>): {
    textStream: AsyncIterable<string>;
    fullStream: AsyncIterable<unknown>;
  };
  export function tool(config: Record<string, unknown>): unknown;
}

declare module 'zod' {
  export const z: Record<string, (...args: unknown[]) => unknown>;
}
`;

const configuredMonacoInstances = new WeakSet<object>();

function configureMonaco(monaco: MonacoInstance) {
  if (configuredMonacoInstances.has(monaco)) {
    return;
  }
  configuredMonacoInstances.add(monaco);

  const jsDefaults = monaco.languages.typescript.javascriptDefaults;
  jsDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
    // Allow top-level `return` (1108), top-level `await` (1375, 1378), and any external NPM module (2307)
    diagnosticCodesToIgnore: [1108, 1375, 1378, 2307],
  });
  jsDefaults.setCompilerOptions({
    target: monaco.languages.typescript.ScriptTarget.ES2022,
    module: monaco.languages.typescript.ModuleKind.ESNext,
    allowNonTsExtensions: true,
    allowJs: true,
    checkJs: false,
    noEmit: true,
  });
  jsDefaults.addExtraLib(PLACEHOLDER_TYPE_DEFS, 'ts:freerouter-adapter-globals.d.ts');

  monaco.languages.registerCompletionItemProvider('javascript', {
    triggerCharacters: ['$', "'", '"'],
    provideCompletionItems(
      model: {
        getLineContent(lineNumber: number): string;
        getWordUntilPosition(position: { lineNumber: number; column: number }): {
          startColumn: number;
          endColumn: number;
        };
      },
      position: { lineNumber: number; column: number }
    ) {
      const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const baseRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      // Suggest popular NPM packages inside import ... from '...' or require('...') (all NPM packages are permitted)
      if (/\b(?:from|require\s*\()\s*['"][^'"]*$/.test(linePrefix)) {
        const quoteIdx = Math.max(linePrefix.lastIndexOf("'"), linePrefix.lastIndexOf('"'));
        const pkgRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: quoteIdx + 2,
          endColumn: position.column,
        };
        return {
          suggestions: SUGGESTED_CODE_PACKAGES.map((pkg) => ({
            label: pkg,
            kind: monaco.languages.CompletionItemKind.Module,
            detail: 'NPM package (all registry packages supported)',
            documentation: `Popular NPM package: ${pkg}. Any valid NPM registry package can be imported.`,
            insertText: pkg,
            range: pkgRange,
          })),
        };
      }

      // Suggest FreeRouter placeholders when typing `$`
      if (/\$[A-Za-z0-9_]*$/.test(linePrefix)) {
        const dollarIdx = linePrefix.lastIndexOf('$');
        const placeholderRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: dollarIdx + 1,
          endColumn: position.column,
        };
        return {
          suggestions: CODE_PLACEHOLDERS.map((ph) => ({
            label: ph.name,
            kind: monaco.languages.CompletionItemKind.Variable,
            detail: `e.g. ${ph.example}`,
            documentation: ph.description,
            insertText: ph.name,
            range: placeholderRange,
          })),
        };
      }

      // Include snippet-friendly placeholder suggestions in normal context
      return {
        suggestions: CODE_PLACEHOLDERS.map((ph) => ({
          label: ph.name,
          kind: monaco.languages.CompletionItemKind.Variable,
          detail: ph.description,
          insertText: ph.name,
          range: baseRange,
        })),
      };
    },
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

const CodeAdapterEditor = forwardRef<CodeAdapterEditorHandle, CodeAdapterEditorProps>(
  function CodeAdapterEditor(
    {
      id,
      labelledBy,
      value,
      onChange,
      height = 280,
      ariaLabel = 'NPM Adapter Code Editor',
      readOnly = false,
      defaultTheme = 'vs',
    },
    ref
  ) {
    const editorRef = useRef<EditorInstance | null>(null);
    const monacoRef = useRef<MonacoInstance | null>(null);
    const [theme, setTheme] = useState<'vs' | 'vs-dark'>(defaultTheme);
    const [copied, setCopied] = useState(false);
    const [cursor, setCursor] = useState<{ line: number; column: number }>({ line: 1, column: 1 });
    const [editorReady, setEditorReady] = useState(false);

    const analysis = useMemo(() => analyzeCodeAdapterSource(value), [value]);

    const applyMarkers = useCallback(
      (monaco: MonacoInstance | null, editor: EditorInstance | null, source: ReturnType<typeof analyzeCodeAdapterSource>) => {
        if (!monaco || !editor) return;
        const model = editor.getModel();
        if (!model) return;
        const markers = source.issues.map((issue) => ({
          severity:
            issue.severity === 'error'
              ? monaco.MarkerSeverity.Error
              : monaco.MarkerSeverity.Warning,
          message: issue.message,
          startLineNumber: issue.startLineNumber,
          startColumn: issue.startColumn,
          endLineNumber: issue.endLineNumber,
          endColumn: issue.endColumn,
        }));
        monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
      },
      []
    );

    useEffect(() => {
      if (editorReady) {
        applyMarkers(monacoRef.current, editorRef.current, analysis);
      }
    }, [analysis, applyMarkers, editorReady]);

    const handleBeforeMount: BeforeMount = (monaco) => {
      monacoRef.current = monaco;
      configureMonaco(monaco);
    };

    const handleMount: OnMount = (editor, monaco) => {
      editorRef.current = editor;
      monacoRef.current = monaco;
      configureMonaco(monaco);
      setEditorReady(true);
      applyMarkers(monaco, editor, analysis);

      const pos = editor.getPosition();
      if (pos) {
        setCursor({ line: pos.lineNumber, column: pos.column });
      }
      editor.onDidChangeCursorPosition((ev) => {
        setCursor({ line: ev.position.lineNumber, column: ev.position.column });
      });
    };

    const handleFormat = useCallback(() => {
      const editor = editorRef.current;
      if (!editor || readOnly) return;
      void editor.getAction('editor.action.formatDocument')?.run();
      editor.focus();
    }, [readOnly]);

    const handleCopy = useCallback(async () => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      } catch {
        // clipboard may be blocked in restricted contexts
      }
    }, [value]);

    useImperativeHandle(
      ref,
      () => ({
        insertText(text: string) {
          const editor = editorRef.current;
          if (!editor) {
            onChange(`${value}${value.endsWith(' ') || value.endsWith('\n') ? '' : ' '}${text}`);
            return;
          }
          const selection = editor.getSelection();
          const pos = editor.getPosition();
          const range =
            selection ??
            (pos
              ? {
                  startLineNumber: pos.lineNumber,
                  startColumn: pos.column,
                  endLineNumber: pos.lineNumber,
                  endColumn: pos.column,
                }
              : null);
          if (range) {
            editor.pushUndoStop();
            editor.executeEdits('freerouter-placeholder', [
              {
                range,
                text,
                forceMoveMarkers: true,
              },
            ]);
            editor.pushUndoStop();
          }
          editor.focus();
        },
        format: handleFormat,
        focus() {
          editorRef.current?.focus();
        },
      }),
      [handleFormat, onChange, value]
    );

    const isDark = theme === 'vs-dark';
    const editorHeight = typeof height === 'number' ? `${height}px` : height;
    const firstIssue = analysis.issues[0];

    return (
      <div
        id={id}
        role="group"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : ariaLabel}
        data-testid="monaco-code-editor"
        data-theme={theme}
        className={`w-full rounded-xl overflow-hidden border transition-shadow focus-within:ring-2 focus-within:ring-blue-500/40 focus-within:border-blue-500 ${
          isDark ? 'border-slate-700 bg-[#1e1e1e]' : 'border-slate-200 bg-white'
        }`}
      >
        {/* Slim Editor Toolbar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b text-[11px] ${
            isDark
              ? 'bg-[#252526] border-slate-700/80 text-slate-300'
              : 'bg-slate-50 border-slate-200/90 text-slate-600'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-mono font-medium shrink-0">
              <Code2 className="w-3.5 h-3.5 text-blue-500" />
              JavaScript · ESM
            </span>
            <span aria-hidden="true" className={isDark ? 'text-slate-600' : 'text-slate-300'}>
              |
            </span>
            <span className="font-mono truncate">
              {analysis.packages.length > 0
                ? analysis.packages.join(', ')
                : 'Built-in $fetch'}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!readOnly && (
              <button
                type="button"
                onClick={handleFormat}
                aria-label="Format adapter code"
                title="Format document (Shift+Alt+F)"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  isDark
                    ? 'hover:bg-slate-700 text-slate-200'
                    : 'hover:bg-slate-200/70 text-slate-700'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Format
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy adapter code"
              title="Copy code"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                isDark
                  ? 'hover:bg-slate-700 text-slate-200'
                  : 'hover:bg-slate-200/70 text-slate-700'
              }`}
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'vs' ? 'vs-dark' : 'vs'))}
              aria-label={isDark ? 'Switch editor to light theme' : 'Switch editor to dark theme'}
              title={isDark ? 'Light theme' : 'Dark theme'}
              className={`inline-flex items-center justify-center p-1 rounded-md transition-colors cursor-pointer ${
                isDark
                  ? 'hover:bg-slate-700 text-slate-200'
                  : 'hover:bg-slate-200/70 text-slate-700'
              }`}
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Monaco Surface */}
        <div style={{ height: editorHeight }} className="w-full relative">
          <MonacoEditor
            height="100%"
            defaultLanguage="javascript"
            theme={theme}
            value={value}
            onChange={(nextValue) => onChange(nextValue ?? '')}
            beforeMount={handleBeforeMount}
            onMount={handleMount}
            options={{
              readOnly,
              ariaLabel,
              minimap: { enabled: false },
              fontSize: 12.5,
              lineHeight: 20,
              fontFamily:
                'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
              tabSize: 2,
              insertSpaces: true,
              wordWrap: 'on',
              scrollBeyondLastLine: false,
              automaticLayout: true,
              bracketPairColorization: { enabled: true },
              padding: { top: 10, bottom: 10 },
              renderLineHighlight: 'gutter',
              suggestOnTriggerCharacters: true,
              quickSuggestions: { other: true, comments: false, strings: true },
              fixedOverflowWidgets: true,
            }}
          />
        </div>

        {/* Slim Status Footer */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t text-[11px] font-mono ${
            isDark
              ? 'bg-[#252526] border-slate-700/80 text-slate-400'
              : 'bg-slate-50 border-slate-200/90 text-slate-500'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            {analysis.ok ? (
              <span className={`inline-flex items-center gap-1 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Valid adapter
              </span>
            ) : (
              <span
                title={firstIssue?.message}
                className={`inline-flex items-center gap-1 truncate ${isDark ? 'text-red-400' : 'text-red-700'}`}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Ln {firstIssue?.startLineNumber}: {firstIssue?.message}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 tabular-nums">
            <span>
              Ln {cursor.line}, Col {cursor.column}
            </span>
            <span
              className={
                analysis.byteSize > MAX_CODE_ADAPTER_BYTES
                  ? isDark
                    ? 'text-red-400 font-semibold'
                    : 'text-red-700 font-semibold'
                  : undefined
              }
            >
              {formatBytes(analysis.byteSize)} / {MAX_CODE_ADAPTER_BYTES / 1024} KB
            </span>
          </div>
        </div>
      </div>
    );
  }
);

export default CodeAdapterEditor;
