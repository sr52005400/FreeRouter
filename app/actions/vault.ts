'use server';

import { headers } from 'next/headers';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import type { VaultPayload } from '@/lib/types';
import {
  type CreateVaultProviderInput,
  type UpdateVaultProviderInput,
  createVaultProvider,
  deleteVaultProvider,
  getVaultStateForUser,
  probeVaultProvider,
  updateVaultProvider,
} from '@/lib/vault-service';

async function resolveActionClientIp(): Promise<string> {
  const hdrs = await headers();
  const forwarded = hdrs.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = hdrs.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'unknown-client';
}

export async function getVaultStateAction(idToken?: string | null): Promise<VaultPayload> {
  const user = idToken ? await verifyFirebaseIdToken(idToken) : null;
  return await getVaultStateForUser(user);
}

export async function createProviderAction(
  idToken: string,
  input: CreateVaultProviderInput
) {
  const [user, clientIp] = await Promise.all([
    verifyFirebaseIdToken(idToken),
    resolveActionClientIp(),
  ]);
  return createVaultProvider(user, clientIp, input);
}

export async function updateProviderAction(
  idToken: string,
  providerId: string,
  patch: UpdateVaultProviderInput
) {
  const [user, clientIp] = await Promise.all([
    verifyFirebaseIdToken(idToken),
    resolveActionClientIp(),
  ]);
  return updateVaultProvider(user, clientIp, providerId, patch);
}

export async function deleteProviderAction(idToken: string, providerId: string) {
  const [user, clientIp] = await Promise.all([
    verifyFirebaseIdToken(idToken),
    resolveActionClientIp(),
  ]);
  return deleteVaultProvider(user, clientIp, providerId);
}

export async function probeProviderAction(idToken: string, providerId: string) {
  const [user, clientIp] = await Promise.all([
    verifyFirebaseIdToken(idToken),
    resolveActionClientIp(),
  ]);
  return probeVaultProvider(user, clientIp, providerId);
}
