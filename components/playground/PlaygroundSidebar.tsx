'use client';

import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  ChevronDown,
  MessageSquare,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  PROTOCOL_CONFIG,
  type ChatThread,
  type PlaygroundProtocol,
  type SavedPreset,
} from '@/lib/playground-helpers';

interface PlaygroundSidebarProps {
  threads: ChatThread[];
  activeThreadId: string;
  isAuthenticated: boolean;
  presets: SavedPreset[];
  presetTitle: string;
  savingPreset: boolean;
  paramsOpen: boolean;
  protocol: PlaygroundProtocol;
  systemPrompt: string;
  temperature: number;
  maxTokens: number | '';
  streamEnabled: boolean;
  onNewChat: () => void;
  onSelectThread: (thread: ChatThread) => void;
  onDeleteThread: (threadId: string, e: React.MouseEvent) => void;
  onPresetTitleChange: (title: string) => void;
  onSavePreset: () => void;
  onApplyPreset: (preset: SavedPreset) => void;
  onDeletePreset: (id: string) => void;
  onToggleParams: () => void;
  onProtocolChange: (protocol: PlaygroundProtocol) => void;
  onSystemPromptChange: (value: string) => void;
  onTemperatureChange: (value: number) => void;
  onMaxTokensChange: (value: number | '') => void;
  onStreamEnabledChange: (enabled: boolean) => void;
}

export default function PlaygroundSidebar({
  threads,
  activeThreadId,
  isAuthenticated,
  presets,
  presetTitle,
  savingPreset,
  paramsOpen,
  protocol,
  systemPrompt,
  temperature,
  maxTokens,
  streamEnabled,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onPresetTitleChange,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onToggleParams,
  onProtocolChange,
  onSystemPromptChange,
  onTemperatureChange,
  onMaxTokensChange,
  onStreamEnabledChange,
}: PlaygroundSidebarProps) {
  return (
    <div className="flex flex-col h-full">
      {/* New Chat Button */}
      <div className="p-3 border-b border-slate-200/80">
        <button
          type="button"
          onClick={onNewChat}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-xl hover:bg-slate-100/70 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-600" />
            New chat
          </span>
          <span className="font-mono text-[10px] text-slate-400">Reset</span>
        </button>
      </div>

      {/* Chats + Saved Presets */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-5">
        <div className="space-y-1">
          <p className="px-2 text-[11px] font-medium text-slate-500">Conversations</p>
          {threads.map((thread) => {
            const isCurrent = thread.id === activeThreadId;
            return (
              <div
                key={thread.id}
                className={`group flex items-center justify-between gap-1 rounded-xl text-xs transition-colors ${
                  isCurrent
                    ? 'bg-white text-slate-950 font-medium border border-slate-200/90 shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-200/50 border border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectThread(thread)}
                  className="flex-1 flex items-center gap-2 min-w-0 px-2.5 py-2 text-left cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{thread.title}</span>
                </button>
                {threads.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Delete conversation ${thread.title}`}
                    onClick={(e) => onDeleteThread(thread.id, e)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 p-1.5 mr-1 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Cloud Presets */}
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
          <div className="px-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500">Saved Presets</span>
            <Bookmark className="w-3 h-3 text-slate-400" />
          </div>

          {!isAuthenticated ? (
            <p className="px-2 text-[11px] text-slate-500 leading-relaxed">
              Sign in with Google to save model &amp; system prompt presets.
            </p>
          ) : (
            <div className="space-y-2 px-1">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={presetTitle}
                  onChange={(e) => onPresetTitleChange(e.target.value)}
                  placeholder="Preset name..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={onSavePreset}
                  disabled={savingPreset}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                >
                  Save
                </button>
              </div>
              {presets.map((preset) => (
                <div
                  key={preset.id}
                  className="group flex items-center justify-between gap-1 rounded-lg text-xs text-slate-700 hover:bg-white border border-transparent hover:border-slate-200/80 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onApplyPreset(preset)}
                    className="flex-1 min-w-0 px-2 py-1.5 text-left cursor-pointer"
                  >
                    <p className="truncate font-medium text-slate-900">{preset.title}</p>
                    <p className="truncate font-mono text-[10px] text-slate-500">{preset.model}</p>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete preset ${preset.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePreset(preset.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 p-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Parameters Accordion */}
      <div className="border-t border-slate-200/80 p-2.5 bg-slate-50">
        <button
          type="button"
          onClick={onToggleParams}
          className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-white rounded-xl transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            Parameters &amp; System
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              paramsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <AnimatePresence initial={false}>
          {paramsOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden"
            >
              <div className="pt-2.5 px-1 space-y-3 text-xs">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-500">Protocol</span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-200/60 rounded-lg">
                    {(Object.keys(PROTOCOL_CONFIG) as PlaygroundProtocol[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onProtocolChange(key)}
                        className={`py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          protocol === key
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {PROTOCOL_CONFIG[key].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="pg-system-prompt" className="text-[11px] font-medium text-slate-500">
                    System Instructions
                  </label>
                  <textarea
                    id="pg-system-prompt"
                    rows={2}
                    value={systemPrompt}
                    onChange={(e) => onSystemPromptChange(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 font-medium">Temperature</span>
                    <span className="font-mono tabular-nums text-slate-800">{temperature}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={temperature}
                    onChange={(e) => onTemperatureChange(Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <div className="space-y-1">
                    <label htmlFor="pg-max-tokens" className="text-[11px] font-medium text-slate-500">
                      Max Tokens
                    </label>
                    <input
                      id="pg-max-tokens"
                      type="number"
                      min={1}
                      max={128000}
                      placeholder="Auto"
                      value={maxTokens}
                      onChange={(e) =>
                        onMaxTokensChange(e.target.value === '' ? '' : Number(e.target.value))
                      }
                      className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 pt-4 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={streamEnabled}
                      onChange={(e) => onStreamEnabledChange(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Stream SSE</span>
                  </label>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
