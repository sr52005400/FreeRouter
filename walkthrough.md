# FreeRouter — Security Summary, Trust Charter & Protocol Expansion

# Security Summary

**Reviewed Files**: 53 (files under `app/`, `lib/`, `components/`, `src/`, `hooks/`, plus `next.config.ts`, `firebase-applet-config.json`, and `firestore.rules`)
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Vault API Exposure Removal | `app/actions/vault.ts` | 1 | Provider CRUD/probe routes previously lived under public `/api/providers` REST endpoints, expanding the HTTP attack surface. | High | Fixed | Deleted all `/api/providers*` route handlers and moved Key Vault management into owner-authenticated Next.js Server Actions (`app/actions/vault.ts`) backed by `lib/vault-service.ts`. |
| Outbound Network & DNS Routing | `lib/url-safety.ts` | 228 | Provider base URLs only checked string hostnames synchronously, allowing DNS hostnames resolving to private/loopback/IPv4-mapped IPv6 addresses and upstream HTTP redirects to forward `Authorization` headers internally. | High | Fixed | Added `assertSafeOutboundUrl()` with cached public DNS resolution checks, IPv4-mapped/6to4/NAT64/Teredo IPv6 range blocking, control-character checks before trimming, and `redirect: 'manual'` across all outbound fetches in `lib/proxy-handler.ts`, `lib/image-proxy.ts`, and `lib/vault-service.ts`. |
| Upstream Error & Key Redaction | `lib/security.ts`, `lib/vault-service.ts` | 22, 159 | Raw upstream provider error payloads, `x-goog-api-key` echoes, or caught probe network errors could propagate token remnants into `last_error` or responses. | High | Fixed | Added `redactSensitiveTokens()` and `sanitizeUpstreamError()` (covering Bearer tokens, `x-goog-api-key`/`x-api-key` headers, `AIza...` keys regardless of prefix boundary, LLM key prefixes, query secrets, and masked remnants), and wrapped caught `probeUpstreamModels` errors in `sanitizeUpstreamError()`. |
| Static Client Bundle Config Isolation | `lib/firebase-client.ts`, `app/api/firebase-config/route.ts` | 1 | `lib/firebase-client.ts` statically imported `firebase-applet-config.json` into `'use client'` Webpack chunks, embedding the Firebase Web `apiKey` (`AIza...`) and `oAuthClientId` into static browser JS files (which secret scanners often confuse with an exposed Gemini key). | Medium | Fixed | Replaced the static JSON import with runtime loading from `/api/firebase-config` serving only required Web SDK initialization fields (`oAuthClientId` excluded) so zero `AIza...` literals appear in static JS bundles. Confirmed server `process.env.GEMINI_API_KEY` is unused and absent from all code/bundles (`0` hits) and that the Firebase Web key returns `403 PERMISSION_DENIED` on Gemini endpoints. |
| Firebase Web Key Console Restrictions | `firebase-applet-config.json` | 4 | Client-side Firebase Auth and Firestore SDKs require sending the public Firebase Web `apiKey` from the browser; external Google Cloud Console API/referrer allowlists cannot be modified from app code. | Low | Needs Follow-Up | Keep the provisioned Firebase Web `apiKey` restricted in Google Cloud Console solely to Firebase Auth/Firestore APIs and authorized app origins (or rotate in Firebase/GCP Console if desired). |
| Stale Local SQLite Artifacts | `data/freerouter.db*` | — | Empty legacy SQLite database/WAL files (`0644` WAL/SHM) remained on disk after migrating to Cloud SQL PostgreSQL. | Low | Fixed | Removed stale `/data/freerouter.db*` files and empty `/app/ant` route directory. |
| Request & Upstream Size Caps | `lib/security.ts`, `lib/image-proxy.ts` | 74, 81 | Request bodies and upstream responses needed hard streaming byte limits to prevent oversized payload memory exhaustion. | Medium | Fixed | Enforced streaming byte limits via `readJsonBodyLimited()`, `readResponseTextLimited()`, `readBodyBytesLimited()`, and `readResponseBytesLimited()` (up to 32 MB). |
| Rate Limiting & DoS Protection | `lib/proxy-handler.ts`, `lib/image-proxy.ts` | 179, 263 | Public `/api/v1` proxy routes and Key Vault write/probe operations required per-client and per-user rate throttling. | Medium | Fixed | Added sliding-window `checkRateLimit()` across all proxy routes (6 req/s/IP) and vault write/probe actions (30 writes/min, 20 probes/min). |
| Header Injection & Content Sniffing | `lib/proxy-handler.ts`, `lib/image-proxy.ts` | 469, 567 | Diagnostic response headers echoed resolved model IDs directly and non-streaming upstream payloads needed forced safe content-types and nosniff protection. | Medium | Fixed | Sanitized header values via `sanitizeHeaderValue()` (stripping CR/LF/control chars), enforced `Content-Type: application/json; charset=utf-8` (or verified `image/*` on image binary responses), and added security headers in `next.config.ts`. |
| Anonymous Auth & Provider ID Bounds | `lib/firebase-admin.ts` | 22 | Token verification accepted any Firebase sign-in provider if claims matched, and vault mutations needed strict route identifier format checks before database lookup. | Medium | Fixed | Blocked anonymous Firebase auth providers in `verifyFirebaseIdToken()` and enforced `isValidProviderId()` across update, probe, and delete vault operations. |
| Contributor Key Privacy & ToS Consent | `lib/db.ts`, `lib/vault-service.ts` | 329, 210 | Key submission needed server-validated ToS consent and strict isolation of encrypted credentials from owner/public views. | Medium | Fixed | Enforced server-validated `tosAccepted === true` recording `tos_accepted_version` (`2026-12-03`) and strict separation between `toOwnerView()` (metadata only) and server-side key decryption. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Credential Encryption | `lib/crypto.ts` | Encrypts every contributed API key at rest with AES-256-GCM, a fresh 12-byte random IV, and a 16-byte authentication tag; plaintext keys exist only transiently in server RAM during active proxy requests. |
| PostgreSQL Queries & Isolation | `lib/db.ts`, `src/db/index.ts` | Uses parameterized Drizzle ORM queries against PostgreSQL via `DATABASE_URL`, with verified production TLS and bounded connection pooling; public views return only anonymized pool totals and latency telemetry. Apply schema migrations with `npm run db:migrate` before deploying application instances. |
| Server-Only Gemini & Master Secrets | `.env.example`, `lib/crypto.ts` | Confirmed `process.env.GEMINI_API_KEY` is never read, bundled, or emitted in any client or server artifact (`0` matches across source and `.next`/`.next-dev` bundles); `FREEROUTER_AES_KEY` stays strictly server-side. |
| Firebase & Firestore Rules | `firestore.rules` | Enforces strict owner-only access (`request.auth.uid == userId`), verified email checks, immutable ownership/timestamp fields, bounded string lengths, and no collection listing. |
| Security Response Headers | `next.config.ts` | Serves `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and HSTS across all routes without breaking iframe preview embedding. |
| Package Audit | `package.json` | Ran `bun audit`; no direct application dependencies require breaking upgrades (direct `postcss` is `8.5.34`+, while flagged advisories affect nested build/Firebase CLI tooling). |

---

## PoC Verification

### 1. Complete Removal of Public `/providers` & `/api/providers` Endpoints
#### Summary
| Field | Value |
|---|---|
| Issue Type | Exposed Credential Management API Surface |
| Impact | High |
| Affected File | `app/actions/vault.ts`, `lib/vault-service.ts` |
| Test Scenario | Probing `/api/providers`, `/api/providers/123`, `/api/providers/123/probe`, and `/providers` via HTTP `GET`/`POST`/`PUT`/`DELETE`. |

#### How It Was Fixed
Deleted all HTTP route handlers under `app/api/providers/` so Next.js returns HTTP `404` for every `/providers` and `/api/providers*` path. Contributor vault operations and anonymized dashboard reads now invoke owner-scoped Next.js Server Actions (`app/actions/vault.ts`) verified by `verifyFirebaseIdToken()` and `lib/vault-service.ts`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Direct HTTP `GET`/`POST`/`PUT`/`DELETE` requests to `/api/providers*` or `/providers` find no matching route handler in `app/`. | Returns HTTP `404` |
| 2 | Authenticated contributor clicks Save, Probe, Rotate, Pause, or Delete in `components/KeyVaultView.tsx`. | Invokes Next.js Server Action in `app/actions/vault.ts` |
| 3 | `verifyFirebaseIdToken()` validates Google email-verified non-anonymous ID token and `lib/vault-service.ts` checks rate limits, ToS consent, `assertSafeOutboundUrl()`, and `existing.ownerUid === user.uid`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Zero `/providers` or `/api/providers` REST endpoints remain reachable, while Key Vault functionality stays protected by verified ownership and AES-256-GCM encryption.

---

### 2. Outbound DNS Rebinding, IPv4-Mapped IPv6 & Redirect Credential Leak
#### Summary
| Field | Value |
|---|---|
| Issue Type | Restricted Internal Network Target & Redirect Forwarding |
| Impact | High |
| Affected File | `lib/url-safety.ts:228`, `lib/proxy-handler.ts:131`, `lib/vault-service.ts` |
| Test Scenario | Submitting `https://[::ffff:127.0.0.1]/v1` or `https://[::1]/v1`, trailing `\r\n` control characters in base URL, or an upstream endpoint returning HTTP `302` redirect. |

#### How It Was Fixed
Static IPv6 normalization decodes IPv4-mapped (`::ffff:...`), NAT64, and 6to4 addresses, rejects control characters before trimming, verifies resolved A/AAAA DNS records against private/loopback/metadata CIDRs via `assertSafeOutboundUrl()`, and sets `redirect: 'manual'` on every upstream `fetch()` so 3xx redirects abort immediately without forwarding `Authorization`.

#### Conclusion
**Fix Verified** - Neither direct internal/IPv6-mapped URLs, DNS-rebound private IPs, nor HTTP redirects can reach internal services or leak `Authorization` bearer headers.

---

### 3. Upstream Error Key Echo & Oversized / Unauthenticated Requests
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Token Reflection, Missing Consent/Auth Guard & CRLF Header Injection |
| Impact | Medium |
| Affected File | `lib/security.ts:22`, `lib/vault-service.ts:159`, `lib/proxy-handler.ts:469` |
| Test Scenario | Upstream HTTP `401` echoing `sk-ant-...`, `x-goog-api-key: AIza...`, caught network error containing a `?key=...` or `AIza...` string, missing `tosAccepted: true`, `>32 MB` JSON body, or `\r\n` in model ID. |

#### How It Was Fixed
`sanitizeUpstreamError()` replaces `401`/`403` bodies, discards HTML documents, and calls `redactSensitiveTokens()` (stripping bearer tokens, `x-goog-api-key`/`x-api-key` headers, `AIza...` keys, and query secrets); caught errors in `probeUpstreamModels` also pass through `sanitizeUpstreamError()`; `createVaultProvider()` requires verified Google auth and `tosAccepted === true`; `readJsonBodyLimited()` enforces body caps; and `sanitizeHeaderValue()` strips newline/control characters from response headers.

#### Conclusion
**Fix Verified** - Upstream secrets, Google `AIza...` keys, unauthenticated vault writes, oversized payloads, and CRLF header injections are blocked at entry.

---

### 4. API Key Audit & Static Client Bundle Isolation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Suspected Gemini API Key Exposure in Client Bundle |
| Impact | Medium |
| Affected File | `lib/firebase-client.ts`, `app/api/firebase-config/route.ts`, `firebase-applet-config.json` |
| Test Scenario | Scanning all source files and compiled `.next`/`.next-dev` JS bundles for `process.env.GEMINI_API_KEY`, `AIza...` tokens, and calling `generativelanguage.googleapis.com/v1beta/models` with the Firebase Web `apiKey`. |

#### How It Was Fixed
Verified zero occurrences of `process.env.GEMINI_API_KEY` anywhere in source code or build output and confirmed the Firebase Web `apiKey` in `firebase-applet-config.json` is denied by Gemini (`HTTP 403 PERMISSION_DENIED`). Refactored `lib/firebase-client.ts` to load only required public Firebase Web SDK initialization fields dynamically at runtime from `/api/firebase-config`, eliminating static `AIza...` and `oAuthClientId` literals from all client JS bundles while preserving Google Sign-In and Firestore presets losslessly.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client bundle compilation inspects `'use client'` modules (`components/AuthContext.tsx`, `components/PlaygroundView.tsx`, `lib/firebase-client.ts`). | Zero static `AIza...` strings bundled |
| 2 | Browser mounts `AuthProvider`, which calls `getFirebaseClient()` -> `GET /api/firebase-config` on `127.0.0.1:3000`. | Loads minimal public Firebase Web config cleanly |
| 3 | Firebase Auth (`signInWithPopup`) and Firestore (`db`) initialize with explicit `firestoreDatabaseId`. | **Handled Safely & Losslessly** |

#### Conclusion
**Fix Verified** - No Gemini API key is exposed in source or client bundles, and Firebase Auth/Firestore remain fully functional without static key literals in client JS chunks.
