'use client';

import React from 'react';
import { Check, ChevronRight, Copy, KeyRound, RotateCcw, Waypoints } from 'lucide-react';
import PlaygroundMarkdown from '../PlaygroundMarkdown';
import { STARTER_PROMPTS, type ChatMessage } from '@/lib/playground-helpers';
import type { ActiveView, ResolveModelResponse } from '@/lib/types';

interface PlaygroundMessagesProps {
  model: string;
  messages: ChatMessage[];
  running: boolean;
  copiedMessageId: string | null;
  expandedReasoningIds: Record<string, boolean>;
  activeMetaModel: ResolveModelResponse['meta_model'] | null;
  topResolved: ResolveModelResponse['matched_providers'][number] | null;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onNavigate: (view: ActiveView) => void;
  onSendStarter: (prompt: string) => void;
  onToggleReasoning: (messageId: string) => void;
  onCopyMessage: (messageId: string, content: string) => void;
  onRegenerateLast: () => void;
}

export default function PlaygroundMessages({
  model,
  messages,
  running,
  copiedMessageId,
  expandedReasoningIds,
  activeMetaModel,
  topResolved,
  messagesEndRef,
  onNavigate,
  onSendStarter,
  onToggleReasoning,
  onCopyMessage,
  onRegenerateLast,
}: PlaygroundMessagesProps) {
  return (
    <div className="flex-1 overflow-y-auto">
      {messages.length === 0 ? (
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-10 min-h-full flex flex-col items-center justify-start sm:justify-center text-center space-y-4 sm:space-y-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200/80 text-slate-800 mx-auto">
              <Waypoints className="w-5 h-5" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
              What can I help with?
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {activeMetaModel
                ? `Using meta-model ${activeMetaModel.id} (${activeMetaModel.merged_models.length} merged models · ${activeMetaModel.healthy_providers} active hosts)`
                : topResolved
                  ? `Routing ${model} to ${topResolved.upstream_model_id}`
                  : `Selected model: ${model}`}
            </p>
          </div>

          {!topResolved && (
            <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50/80 border border-amber-200/80 text-xs text-amber-900">
              <span>No healthy provider in pool yet.</span>
              <button
                type="button"
                onClick={() => onNavigate('vault')}
                className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:text-amber-950 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Add API Key in Key Vault
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left pt-1">
            {STARTER_PROMPTS.map((starter) => (
              <button
                key={starter.title}
                type="button"
                onClick={() => onSendStarter(starter.prompt)}
                className="p-3.5 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 hover:border-slate-300 transition-colors space-y-1 text-left cursor-pointer"
              >
                <p className="text-xs font-semibold text-slate-900">{starter.title}</p>
                <p className="text-xs text-slate-500 line-clamp-1">{starter.subtitle}</p>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {messages.map((msg, idx) => {
            const isLastAssistant = msg.role === 'assistant' && idx === messages.length - 1;
            const reasoningOpen = !!expandedReasoningIds[msg.id];

            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="bg-slate-100 text-slate-950 rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap max-w-[85%] sm:max-w-[78%]">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex items-start gap-3.5 group">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-700 shrink-0 mt-0.5">
                  <Waypoints className="w-3.5 h-3.5" />
                </span>

                <div className="flex-1 min-w-0 space-y-2">
                  {msg.reasoning && (
                    <div className="border border-slate-200/80 rounded-xl bg-slate-50/70 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onToggleReasoning(msg.id)}
                        className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${
                            reasoningOpen ? 'rotate-90' : ''
                          }`}
                        />
                        <span>Reasoning</span>
                      </button>
                      {reasoningOpen && (
                        <div className="px-3 pb-2.5 text-xs text-slate-600 whitespace-pre-wrap border-t border-slate-200/60 pt-2">
                          {msg.reasoning}
                        </div>
                      )}
                    </div>
                  )}

                  {msg.content ? (
                    <PlaygroundMarkdown content={msg.content} />
                  ) : running && isLastAssistant ? (
                    <div className="flex items-center gap-1.5 py-2 text-xs text-slate-400">
                      <span className="inline-block w-1.5 h-4 bg-slate-400 animate-pulse rounded-xs" />
                      <span>Generating...</span>
                    </div>
                  ) : null}

                  {(!running || !isLastAssistant) && msg.content && (
                    <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-400">
                      <button
                        type="button"
                        onClick={() => onCopyMessage(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                      >
                        {copiedMessageId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      {isLastAssistant && (
                        <button
                          type="button"
                          onClick={onRegenerateLast}
                          className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Regenerate</span>
                        </button>
                      )}

                      {msg.resolvedModel && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {msg.resolvedModel}
                          {msg.latencyMs ? ` · ${msg.latencyMs} ms` : ''}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}
