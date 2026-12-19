'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Cpu, Database, KeyRound, Lock, ShieldCheck } from 'lucide-react';

interface VaultAuthGateProps {
  signingIn: boolean;
  authError: string | null;
  onSignInWithGoogle: () => void;
  onOpenTos: () => void;
}

const ENCRYPTION_STEPS = [
  {
    title: 'Plaintext Credential Submitted',
    detail: 'Received over TLS after verifying your Google Firebase ID token.',
    icon: KeyRound,
  },
  {
    title: '12-Byte Random IV Generated',
    detail: 'Fresh CSPRNG initialization vector generated per credential record.',
    icon: Cpu,
  },
  {
    title: 'AES-256-GCM Sealed + Auth Tag',
    detail: 'Ciphertext + 16-byte authentication tag prevents tampering before storage.',
    icon: ShieldCheck,
  },
  {
    title: 'Server-Memory Decrypt Only',
    detail: 'Stored encrypted in PostgreSQL; decrypted in RAM strictly during outbound proxy calls.',
    icon: Database,
  },
] as const;

export default function VaultAuthGate({
  signingIn,
  authError,
  onSignInWithGoogle,
  onOpenTos,
}: VaultAuthGateProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
    >
      <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 sm:p-9 flex flex-col justify-between space-y-6 shadow-2xs">
        <div className="space-y-4">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-950 leading-snug">
            Google Authentication Required to Contribute Keys
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Reading the{' '}
            <code className="font-mono text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
              /api/v1
            </code>{' '}
            passthrough proxy is open and requires no API key. However, putting, rotating, probing,
            or deleting upstream API keys in the vault requires signing in with Google so each key
            is bound to its verified owner.
          </p>
          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
              {authError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            onClick={onSignInWithGoogle}
            disabled={signingIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.65)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </motion.button>
          <button
            type="button"
            onClick={onOpenTos}
            className="px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Read Terms &amp; Trust Guarantees
          </button>
        </div>
      </div>

      <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 sm:p-9 space-y-5 shadow-2xs">
        <div className="space-y-1">
          <p className="text-xs font-mono text-emerald-700">Zero-Knowledge Storage Lifecycle</p>
          <h3 className="text-base font-semibold text-slate-950">
            How Your Contributed Keys Stay Sealed
          </h3>
        </div>

        <div className="space-y-3.5">
          {ENCRYPTION_STEPS.map((step, idx) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.title}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2, delay: 0.06 + idx * 0.04 }}
                className="flex items-start gap-3.5"
              >
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 border border-slate-200/80 text-blue-600 shrink-0 mt-0.5">
                  <Icon className="w-4 h-4" />
                </span>
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-950">{step.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{step.detail}</p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
}
