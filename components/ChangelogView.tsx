'use client';

import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, FileClock, KeyRound, Tag } from 'lucide-react';
import { APP_VERSION, CHANGELOG_ENTRIES, type ChangelogChangeItem } from '@/lib/changelog';
import type { ActiveView } from '@/lib/types';

interface ChangelogViewProps {
  onNavigate: (view: ActiveView) => void;
}

const CATEGORY_STYLES: Record<ChangelogChangeItem['category'], string> = {
  Added: 'text-emerald-800 bg-emerald-50 border-emerald-200/80',
  Changed: 'text-blue-800 bg-blue-50 border-blue-200/80',
  Removed: 'text-amber-800 bg-amber-50 border-amber-200/80',
  Fixed: 'text-slate-800 bg-slate-100 border-slate-200/90',
};

export default function ChangelogView({ onNavigate }: ChangelogViewProps) {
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
            Track gateway protocol expansions, routing refinements, security updates, and rate-limit
            architecture changes across FreeRouter releases.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('docs')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            Read API Docs
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onNavigate('vault')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Configure Key Vault
          </motion.button>
        </div>
      </div>

      <section aria-label="Release Timeline" className="space-y-6">
        {CHANGELOG_ENTRIES.map((entry, idx) => (
          <motion.article
            key={entry.version}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: Math.min(idx * 0.05, 0.2), ease: [0.16, 1, 0.3, 1] }}
            className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs"
          >
            <div className="px-6 py-4 bg-slate-50/80 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-slate-950">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  {entry.version}
                </span>
                <span
                  className={`px-2 py-0.5 text-[11px] font-mono font-medium rounded-md border ${
                    entry.channel === 'Beta'
                      ? 'text-blue-800 bg-blue-50 border-blue-200/80'
                      : 'text-emerald-800 bg-emerald-50 border-emerald-200/80'
                  }`}
                >
                  {entry.channel}
                </span>
                {entry.version === APP_VERSION && (
                  <span className="text-[11px] font-mono text-slate-500">Current release</span>
                )}
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-500">
                <FileClock className="w-3.5 h-3.5" />
                <time dateTime={entry.date}>{entry.date}</time>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-950">{entry.title}</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{entry.summary}</p>
              </div>

              <ul className="space-y-2.5 pt-1">
                {entry.changes.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
                    <span
                      className={`mt-0.5 px-2 py-0.5 text-[11px] font-mono font-semibold rounded-md border shrink-0 w-[72px] text-center ${CATEGORY_STYLES[item.category]}`}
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
