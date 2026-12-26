'use client';

import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Cpu,
  DatabaseZap,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { CURRENT_TOS_VERSION } from '@/lib/constants';
import type { ActiveView } from '@/lib/types';

interface TosViewProps {
  onNavigate: (view: ActiveView) => void;
}

const TRUST_GUARANTEES = [
  {
    title: 'Zero Key Exposure',
    detail:
      'Plaintext API keys, partial key masks, and contributor emails are never returned in any API payload, UI table, response header, or activity log.',
    icon: EyeOff,
  },
  {
    title: 'AES-256-GCM Sealed Storage',
    detail:
      'Every credential is encrypted server-side with a fresh 96-bit random IV and 128-bit authentication tag before touching PostgreSQL.',
    icon: Lock,
  },
  {
    title: 'In-Memory Decryption Only',
    detail:
      'Keys are decrypted in ephemeral server RAM strictly during active upstream requests, with HTTP redirects blocked so credentials never forward.',
    icon: Cpu,
  },
  {
    title: 'Zero Prompt & Output Logging',
    detail:
      'Proxy telemetry records only requested model ID, resolved model ID, status code, and latency. Prompts and completions are never persisted.',
    icon: DatabaseZap,
  },
  {
    title: 'Instant Revocation & Erasure',
    detail:
      'Your verified Google account holds exclusive control to pause, rotate, or permanently delete encrypted credentials from the pool at any time.',
    icon: Trash2,
  },
  {
    title: 'Automated Error Secret Redaction',
    detail:
      'Any upstream 401/403 responses or errors containing bearer tokens or key prefixes are automatically stripped before storage or caller response.',
    icon: ShieldCheck,
  },
] as const;

const TERMS_ARTICLES = [
  {
    heading: '01. Credential Custody & Encryption Commitments',
    body: [
      'When you submit an API key and Base URL to the FreeRouter Key Vault, FreeRouter immediately seals the API key using AES-256-GCM authenticated encryption prior to persistence. FreeRouter pledges never to sell, lease, inspect manually, or expose raw API keys or partial key prefixes to proxy consumers or other contributors.',
      'Your Google account email and profile identifier are never displayed publicly, omitted from all /api/v1 proxy endpoints and headers, and stripped from anonymized activity logs.',
    ],
  },
  {
    heading: '02. Exclusive Purpose & Traffic Handling',
    body: [
      'Contributed credentials are used exclusively to execute server-side passthrough inference, embedding, and image requests routed through /api/v1 (Chat Completions, Responses API, Anthropic Messages via /api/v1/messages, Image Generation & Editing via /api/v1/images, Completions, and Embeddings).',
      'Outbound connections require HTTPS, verified public DNS resolution, and strict redirect blocking (3xx redirects are rejected) so your Authorization header is never forwarded to a third-party redirect target.',
    ],
  },
  {
    heading: '03. Contributor Authority, Pause & Permanent Deletion',
    body: [
      'You retain 100% ownership and control over your upstream provider credentials. Signing in with the verified Google account that created a route grants instant access to probe health, rotate keys, temporarily disable routing, or permanently delete the record.',
      'Deleting a provider immediately purges its encrypted row from the database and invalidates it from the in-memory routing candidate pool.',
    ],
  },
  {
    heading: '04. Automated Abuse Prevention & Circuit Breakers',
    body: [
      'FreeRouter imposes no global client rate limit on inference endpoints. Instead, contributors can optionally configure per-provider request quotas (per second, per minute, or per day; setting 0 assumes no rate limits), or leave custom limits disabled so FreeRouter automatically respects native upstream rate limits via exponential backoff on HTTP 429 responses.',
      'To safeguard keys, authentication errors (HTTP 401/403) trigger a 5-minute cooldown, and contributors represent that they are authorized to share quota for the submitted API key under the upstream provider terms and agree not to submit credentials pointing to internal or private network infrastructure.',
    ],
  },
  {
    heading: '05. Zero Content Retention Policy',
    body: [
      'FreeRouter operates as a stateless streaming passthrough proxy for request content. User prompts, system prompts, tool payloads, images, and model responses pass directly through server memory and are never stored in the PostgreSQL database.',
    ],
  },
] as const;

export default function TosView({ onNavigate }: TosViewProps) {
  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
            <span>FreeRouter Trust Charter</span>
            <span aria-hidden="true">·</span>
            <span>Version {CURRENT_TOS_VERSION}</span>
            <span aria-hidden="true">·</span>
            <span>Enforced Server-Side</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Terms of Service &amp; Key Trust Guarantees
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
            Sharing an API key requires verifiable technical guarantees—not vague promises. Below are
            the exact cryptographic, privacy, and revocation commitments enforced by FreeRouter when
            you contribute a route.
          </p>
        </div>

        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => onNavigate('vault')}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" />
          Open Key Vault
        </motion.button>
      </div>

      {/* 6 Technical Guarantees Grid */}
      <section aria-label="Cryptographic and Privacy Guarantees" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {TRUST_GUARANTEES.map((item, idx) => {
          const Icon = item.icon;
          return (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2.5 shadow-2xs"
            >
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-700 shrink-0">
                  <Icon className="w-4 h-4" />
                </span>
                <span>{item.title}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.detail}</p>
            </motion.div>
          );
        })}
      </section>

      {/* Binding Terms Articles */}
      <section className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 bg-slate-50/90 border-b border-slate-200 text-slate-950 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold">
            <FileCheck2 className="w-4 h-4 text-emerald-600" />
            <span>Binding Contributor &amp; Proxy Usage Terms (v{CURRENT_TOS_VERSION})</span>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Required consent prior to Key Vault submission
          </span>
        </div>

        {TERMS_ARTICLES.map((article) => (
          <article key={article.heading} className="p-6 space-y-2.5">
            <h2 className="text-base font-semibold text-slate-950">{article.heading}</h2>
            <div className="space-y-2 text-sm text-slate-600 leading-relaxed">
              {article.body.map((paragraph, pIdx) => (
                <p key={pIdx}>{paragraph}</p>
              ))}
            </div>
          </article>
        ))}

        <div className="p-6 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            By contributing an API key in Key Vault, you record explicit acceptance of version{' '}
            <code className="font-mono text-slate-900">{CURRENT_TOS_VERSION}</code>. You may delete
            or pause your key at any time.
          </p>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              Read API Docs
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('vault')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-950 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Continue to Key Vault
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
