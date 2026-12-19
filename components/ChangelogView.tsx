'use client';

import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, GitPullRequest, KeyRound } from 'lucide-react';
import { APP_VERSION, CHANGELOG_ENTRIES, type ChangelogChangeItem } from '@/lib/changelog';
import type { ActiveView } from '@/lib/types';

interface ChangelogViewProps {
  onNavigate: (view: ActiveView) => void;
  onOpenSuggestUpdate: () => void;
}

const CATEGORY_TEXT_COLORS: Record<ChangelogChangeItem['category'], string> = {
  Added: 'text-emerald-700',
  Changed: 'text-blue-700',
  Removed: 'text-amber-700',
  Fixed: 'text-slate-700',
};

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export default function ChangelogView({
  onNavigate,
  onOpenSuggestUpdate,
}: ChangelogViewProps) {
  return (
    <div className="space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
            <span>FreeRouter Release History</span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-700 font-semibold">{APP_VERSION}</span>
            <span aria-hidden="true">·</span>
            <span>/api/v1</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Changelogs &amp; Release Notes
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Track gateway protocol expansions, routing refinements, security updates, and autonomous
            contributions across FreeRouter releases.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            onClick={onOpenSuggestUpdate}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.6)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <GitPullRequest className="w-3.5 h-3.5" />
            Suggest Update
          </motion.button>
          <button
            type="button"
            onClick={() => onNavigate('vault')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Key Vault
          </button>
          <button
            type="button"
            onClick={() => onNavigate('docs')}
            className="inline-flex items-center gap-1 px-2.5 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            Docs
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <section aria-label="Release Timeline" className="space-y-6">
        {CHANGELOG_ENTRIES.map((entry, idx) => (
          <motion.article
            key={entry.version}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: Math.min(idx * 0.06, 0.22), ease: EASE_OUT }}
            className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs"
          >
            <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="text-sm font-bold text-slate-950">{entry.version}</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span
                  className={
                    entry.channel === 'Beta'
                      ? 'text-blue-700 font-medium'
                      : entry.channel === 'RC'
                        ? 'text-indigo-700 font-medium'
                        : 'text-emerald-700 font-medium'
                  }
                >
                  {entry.channel}
                </span>
                {entry.version === APP_VERSION && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-slate-600">Current release</span>
                  </>
                )}
              </div>
              <time dateTime={entry.date} className="text-xs font-mono text-slate-500 tabular-nums">
                {entry.date}
              </time>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-950">{entry.title}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{entry.summary}</p>
              </div>

              <ul className="divide-y divide-slate-100">
                {entry.changes.map((item, itemIdx) => (
                  <li
                    key={itemIdx}
                    className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 py-2.5 text-sm text-slate-700 leading-relaxed"
                  >
                    <span
                      className={`text-xs font-mono font-semibold shrink-0 w-20 ${CATEGORY_TEXT_COLORS[item.category]}`}
                    >
                      {item.category}
                    </span>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.article>
        ))}
      </section>
    </div>
  );
}
