'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import SyntaxHighlightedCode from './SyntaxHighlightedCode';

interface PlaygroundMarkdownProps {
  content: string;
}

interface MarkdownSegment {
  type: 'text' | 'code';
  content: string;
  language?: string;
}

function splitCodeBlocks(input: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        content: input.slice(lastIndex, match.index),
      });
    }
    segments.push({
      type: 'code',
      language: match[1]?.trim() || 'text',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      content: input.slice(lastIndex),
    });
  }

  return segments;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const inlineRegex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = inlineRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={`code-${idx++}`}
          className="font-mono text-[12px] bg-slate-100 text-slate-900 px-1.5 py-0.5 rounded border border-slate-200/70"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={`bold-${idx++}`} className="font-semibold text-slate-950">
          {token.slice(2, -2)}
        </strong>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function renderTextBlocks(text: string, baseKey: string): React.ReactNode {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: { ordered: boolean; items: string[] } | null = null;
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join(' ');
    elements.push(
      <p key={`${baseKey}-p-${elements.length}`} className="leading-relaxed text-slate-800">
        {renderInlineFormatting(joined)}
      </p>
    );
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listItems || listItems.items.length === 0) return;
    if (listItems.ordered) {
      elements.push(
        <ol
          key={`${baseKey}-ol-${elements.length}`}
          className="list-decimal pl-5 space-y-1.5 text-slate-800 leading-relaxed"
        >
          {listItems.items.map((item, i) => (
            <li key={i}>{renderInlineFormatting(item)}</li>
          ))}
        </ol>
      );
    } else {
      elements.push(
        <ul
          key={`${baseKey}-ul-${elements.length}`}
          className="list-disc pl-5 space-y-1.5 text-slate-800 leading-relaxed"
        >
          {listItems.items.map((item, i) => (
            <li key={i}>{renderInlineFormatting(item)}</li>
          ))}
        </ul>
      );
    }
    listItems = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      flushList();
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-base font-bold text-slate-950 pt-1'
          : level === 2
            ? 'text-[15px] font-semibold text-slate-950 pt-1'
            : 'text-sm font-semibold text-slate-950 pt-0.5';
      elements.push(
        <div key={`${baseKey}-h-${elements.length}`} className={cls}>
          {renderInlineFormatting(headingMatch[2])}
        </div>
      );
      continue;
    }

    const ulMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      if (!listItems || listItems.ordered) {
        flushList();
        listItems = { ordered: false, items: [] };
      }
      listItems.items.push(ulMatch[1]);
      continue;
    }

    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      if (!listItems || !listItems.ordered) {
        flushList();
        listItems = { ordered: true, items: [] };
      }
      listItems.items.push(olMatch[1]);
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      elements.push(
        <blockquote
          key={`${baseKey}-q-${elements.length}`}
          className="border-l-2 border-slate-300 pl-3 text-slate-600 italic"
        >
          {renderInlineFormatting(quoteMatch[1])}
        </blockquote>
      );
      continue;
    }

    flushList();
    paragraphLines.push(line.trim());
  }

  flushParagraph();
  flushList();

  return <div className="space-y-3">{elements}</div>;
}

function CodeBlockCard({ language, content }: { language: string; content: string }) {
  const [copied, setCopied] = useState(false);
  const lineCount = content ? content.split('\n').length : 0;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="rounded-xl border border-slate-200/90 bg-slate-50/90 overflow-hidden my-2 shadow-2xs">
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-white border-b border-slate-200/80 text-[11px] text-slate-500">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold text-slate-700">{language}</span>
          {lineCount > 1 && (
            <span className="font-mono text-slate-400 tabular-nums">{lineCount} lines</span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-950 transition-colors cursor-pointer shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-600" />
              <span className="text-emerald-700 font-medium">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono leading-relaxed text-slate-900 overflow-x-auto">
        <SyntaxHighlightedCode code={content} language={language} showLineNumbers={lineCount > 3} />
      </pre>
    </div>
  );
}

export default function PlaygroundMarkdown({ content }: PlaygroundMarkdownProps) {
  const segments = splitCodeBlocks(content);
  return (
    <div className="text-sm space-y-2.5">
      {segments.map((seg, i) =>
        seg.type === 'code' ? (
          <CodeBlockCard
            key={`seg-${i}`}
            language={seg.language || 'text'}
            content={seg.content}
          />
        ) : (
          <React.Fragment key={`seg-${i}`}>
            {renderTextBlocks(seg.content, `seg-${i}`)}
          </React.Fragment>
        )
      )}
    </div>
  );
}
