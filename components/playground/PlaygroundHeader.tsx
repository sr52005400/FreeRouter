'use client';

import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Check, ChevronDown, Code2, MessageSquare, PanelLeft, Search } from 'lucide-react';
import type { LiveApiModelEntry } from '@/lib/models-list';
import type { ResolveModelResponse } from '@/lib/types';

interface PlaygroundHeaderProps {
  model: string;
  modelPickerOpen: boolean;
  modelFilter: string;
  liveModels: LiveApiModelEntry[];
  filteredModelEntries: LiveApiModelEntry[];
  activeMetaModel: ResolveModelResponse['meta_model'] | null;
  topResolved: ResolveModelResponse['matched_providers'][number] | null;
  codeDrawerOpen: boolean;
  modelPickerRef: React.RefObject<HTMLDivElement | null>;
  onToggleDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onToggleModelPicker: () => void;
  onModelFilterChange: (value: string) => void;
  onSelectModel: (modelId: string) => void;
  onToggleCodeDrawer: () => void;
  onOpenAgent: () => void;
}

export default function PlaygroundHeader({
  model,
  modelPickerOpen,
  modelFilter,
  liveModels,
  filteredModelEntries,
  activeMetaModel,
  topResolved,
  codeDrawerOpen,
  modelPickerRef,
  onToggleDesktopSidebar,
  onOpenMobileSidebar,
  onToggleModelPicker,
  onModelFilterChange,
  onSelectModel,
  onToggleCodeDrawer,
  onOpenAgent,
}: PlaygroundHeaderProps) {
  return (
    <header className="h-14 border-b border-slate-100 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 bg-white z-20">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onToggleDesktopSidebar}
          aria-label="Toggle sidebar"
          className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open sidebar"
          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        {/* Interactive Model / Meta-Model Selector Dropdown */}
        <div ref={modelPickerRef} className="relative min-w-0">
          <button
            type="button"
            id="playground-model-selector"
            onClick={onToggleModelPicker}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl hover:bg-slate-100/80 transition-colors text-left max-w-[230px] sm:max-w-sm cursor-pointer"
          >
            <span className="font-semibold text-sm text-slate-950 truncate">{model}</span>
            {activeMetaModel && (
              <span className="hidden sm:inline text-[11px] font-mono text-blue-700 shrink-0">
                Meta ({activeMetaModel.merged_models.length})
              </span>
            )}
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          </button>

          <AnimatePresence>
            {modelPickerOpen && (
              <motion.div
                initial={{ opacity: 0, y: 4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="absolute left-0 top-full mt-1.5 w-[min(21rem,calc(100vw-4.5rem))] sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg p-2.5 z-30 space-y-2"
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (modelFilter.trim()) onSelectModel(modelFilter);
                  }}
                  className="relative"
                >
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={modelFilter}
                    onChange={(e) => onModelFilterChange(e.target.value)}
                    placeholder="Search models or enter any custom model ID..."
                    autoFocus
                    className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 focus:bg-white"
                  />
                </form>

                {modelFilter.trim() &&
                  !liveModels.some(
                    (m) => m.id.toLowerCase() === modelFilter.trim().toLowerCase()
                  ) && (
                    <button
                      type="button"
                      onClick={() => onSelectModel(modelFilter)}
                      className="w-full flex items-center justify-between px-3 py-2 text-xs text-blue-700 bg-blue-50/70 hover:bg-blue-100/70 rounded-xl transition-colors cursor-pointer"
                    >
                      <span className="font-mono truncate">
                        Use &quot;{modelFilter.trim()}&quot;
                      </span>
                      <span className="font-medium shrink-0">Select →</span>
                    </button>
                  )}

                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                  {filteredModelEntries.length > 0 ? (
                    filteredModelEntries.map((entry) => {
                      const isSelected = entry.id === model;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => onSelectModel(entry.id)}
                          className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-mono font-medium text-slate-950 truncate">
                              {entry.id}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {entry.freerouter.vendor}
                              {entry.freerouter.is_meta_model
                                ? ` · Meta-model (${entry.freerouter.member_count} merged)`
                                : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {entry.freerouter.healthy_providers}h
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="py-5 px-3 text-center text-xs text-slate-500 space-y-1">
                      <p>
                        {liveModels.length === 0
                          ? 'No live models in pool yet.'
                          : 'No active models match your filter.'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Enter any ID above or add an API key in Key Vault.
                      </p>
                    </div>
                  )}
                </div>

                <div className="pt-1.5 border-t border-slate-100 px-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate">
                    {topResolved
                      ? `Routes to ${topResolved.upstream_model_id} (${topResolved.match_score}%)`
                      : 'No active host for current selection'}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div
          role="tablist"
          aria-label="Playground Mode"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100/90 border border-slate-200/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected="true"
            className="relative inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-950 rounded-md whitespace-nowrap cursor-pointer"
          >
            <motion.span
              layoutId="playground-mode-pill"
              transition={{ type: 'spring', stiffness: 450, damping: 34 }}
              aria-hidden="true"
              className="absolute inset-0 bg-white rounded-md shadow-2xs"
            />
            <MessageSquare className="w-3.5 h-3.5 relative z-10 text-blue-600" />
            <span className="relative z-10">Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="false"
            onClick={onOpenAgent}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-950 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            <span>Agent</span>
          </button>
        </div>
        <span className="hidden xl:inline-block text-xs text-slate-500 font-mono">
          {topResolved ? `${topResolved.match_score}% route ready` : 'No active host'}
        </span>
        <button
          type="button"
          aria-label="View Code"
          onClick={onToggleCodeDrawer}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            codeDrawerOpen
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">View Code</span>
        </button>
      </div>
    </header>
  );
}
