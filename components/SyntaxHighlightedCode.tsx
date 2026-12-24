'use client';

import React, { useMemo } from 'react';
import { highlightCodeToNodes, type HighlightNode } from '@/lib/syntax-highlight';

interface SyntaxHighlightedCodeProps {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  className?: string;
}

function renderNodes(nodes: HighlightNode[], prefix: string): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${prefix}-${index}`;
    if (node.type === 'text') {
      return <React.Fragment key={key}>{node.value}</React.Fragment>;
    }
    return (
      <span key={key} className={node.className.join(' ')}>
        {renderNodes(node.children, key)}
      </span>
    );
  });
}

export default function SyntaxHighlightedCode({
  code,
  language,
  showLineNumbers = false,
  className = '',
}: SyntaxHighlightedCodeProps) {
  const { nodes } = useMemo(() => highlightCodeToNodes(code, language), [code, language]);
  const lineCount = useMemo(() => {
    if (!showLineNumbers || !code) return 0;
    return code.split('\n').length;
  }, [showLineNumbers, code]);

  if (!showLineNumbers) {
    return <code className={className}>{renderNodes(nodes, 'hl')}</code>;
  }

  return (
    <div className="flex min-w-0">
      <div
        aria-hidden="true"
        className="select-none shrink-0 pr-3 mr-3 border-r border-slate-200/80 text-right font-mono text-slate-400 tabular-nums leading-relaxed"
      >
        {Array.from({ length: lineCount }, (_, idx) => (
          <div key={idx}>{idx + 1}</div>
        ))}
      </div>
      <code className={`flex-1 min-w-0 ${className}`}>{renderNodes(nodes, 'hl')}</code>
    </div>
  );
}
