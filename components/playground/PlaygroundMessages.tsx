'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Atom, Check, ChevronRight, Copy, KeyRound, RotateCcw } from 'lucide-react';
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
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-10 min-h-full flex flex-col items-center justify-start sm:justify-center text-center space-y-4 sm:space-y-6"
        >
          <div className="space-y-2.5">
            <motion.div
              whileHover={{ scale: 1.06 }}
              className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-slate-950 text-white shadow-xs mx-auto"
            >
              <Atom className="w-5 h-5 animate-atom-slow" />
            </motion.div>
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
            {STARTER_PROMPTS.map((starter, idx) => (
              <motion.button
                key={starter.title}
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: 0.04 + idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => onSendStarter(starter.prompt)}
                className="p-3.5 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 hover:border-slate-300 transition-colors space-y-1 text-left cursor-pointer shadow-2xs"
              >
                <p className="text-xs font-semibold text-slate-900">{starter.title}</p>
                <p className="text-xs text-slate-500 line-clamp-1">{starter.subtitle}</p>
              </motion.button>
            ))}
          </div>
        </motion.div>
      ) : (
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          {messages.map((msg, idx) => {
            const isLastAssistant = msg.role === 'assistant' && idx === messages.length - 1;
            const reasoningOpen = !!expandedReasoningIds[msg.id];

            if (msg.role === 'user') {
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="flex justify-end"
                >
                  <div className="bg-slate-100 text-slate-950 rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap max-w-[85%] sm:max-w-[78%]">
                    {msg.content}
                  </div>
                </motion.div>
              );
            }

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-start gap-3.5 group"
              >
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-950 text-white shrink-0 mt-0.5 shadow-2xs">
                  <Atom className="w-3.5 h-3.5" />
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
              </motion.div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      )}
    </div>
  );
}
