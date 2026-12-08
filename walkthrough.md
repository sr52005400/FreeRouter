# FreeRouter — Security Summary, Trust Charter & Protocol Expansion

# Security Summary

**Reviewed Files**: 50 (48 files under `app/`, `lib/`, `components/`, `hooks/`, plus `next.config.ts` and `firestore.rules`)
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Vault API Exposure Removal | `app/actions/vault.ts` | 1 | Provider CRUD/probe routes previously lived under public `/api/providers` REST endpoints, expanding the HTTP attack surface. | High | Fixed | Deleted all `/api/providers*` route handlers and moved Key Vault management into owner-authenticated Next.js Server Actions (`app/actions/vault.ts`) backed by `lib/vault-service.ts`. |
| Outbound Network & DNS Routing | `lib/url-safety.ts` | 228 | Provider base URLs only checked string hostnames synchronously, allowing DNS hostnames resolving to private/loopback/IPv4-mapped IPv6 addresses and upstream HTTP redirects to forward `Authorization` headers internally. | High | Fixed | Added `assertSafeOutboundUrl()` with cached public DNS resolution checks, IPv4-mapped/6to4/NAT64/Teredo IPv6 range blocking, control-character checks before trimming, and `redirect: 'manual'` across all outbound fetches in `lib/proxy-handler.ts` and `lib/vault-service.ts`. |
| Upstream Error & Key Redaction | `lib/security.ts` | 22 | Raw upstream provider error payloads (including 401/403 bodies or HTML error pages) could propagate provider key echoes or HTML markup into `last_error` and proxy responses. | High | Fixed | Added `redactSensitiveTokens()` and `sanitizeUpstreamError()` to isolate 401/403 messages, strip HTML pages, and redact Bearer tokens, known key prefixes, query secrets, and masked remnants before storage or response output, plus startup scrubbing in `lib/db.ts`. |
| Request & Upstream Size Caps | `lib/security.ts` | 74 | Request bodies (`req.json()`) and upstream error/JSON reads (`res.text()`) had no hard byte limit, risking memory exhaustion from oversized payloads. | Medium | Fixed | Replaced unbounded reads with streaming `readJsonBodyLimited()` and `readResponseTextLimited()` across proxy and vault handlers. |
| Rate Limiting & DoS Protection | `lib/proxy-handler.ts` | 167 | Public `/api/v1` proxy routes and Key Vault write/probe operations lacked per-client and per-user rate throttling. | Medium | Fixed | Added sliding-window `checkRateLimit()` across proxy routes (6 req/s/IP) and vault write/probe actions (30 writes/min, 20 probes/min). |
| Header Injection & Content Sniffing | `lib/proxy-handler.ts` | 445 | Diagnostic response headers echoed resolved model IDs directly and non-streaming upstream payloads lacked forced JSON content-type and nosniff protection. | Medium | Fixed | Sanitized header values via `sanitizeHeaderValue()` (stripping CR/LF/control chars), enforced `Content-Type: application/json; charset=utf-8` on JSON proxy responses, and added security headers in `next.config.ts`. |
| Anonymous Auth & Provider ID Bounds | `lib/firebase-admin.ts` | 22 | Token verification accepted any Firebase sign-in provider if claims matched, and vault mutations did not validate route identifier format before database lookup. | Medium | Fixed | Blocked anonymous Firebase auth providers in `verifyFirebaseIdToken()` and enforced `isValidProviderId()` across update, probe, and delete vault operations. |
| Contributor Key Privacy & ToS Consent | `lib/db.ts` | 135 | Legacy database records could retain non-empty `owner_email`, `owner_name`, or `masked_key` values, and key submission did not record explicit Terms of Service acceptance server-side. | Medium | Fixed | Added startup scrub clearing legacy PII/masked-key columns, enforced `0o600` permissions on the SQLite database file, and required server-validated `tosAccepted === true` recording `tos_accepted_version` (`2026-12-03`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Credential Encryption | `lib/crypto.ts` | Encrypts every contributed API key at rest with AES-256-GCM, a fresh 12-byte random IV, and a 16-byte authentication tag; plaintext keys exist only transiently in server RAM during active proxy requests. |
| SQLite Queries & Isolation | `lib/db.ts` | Uses prepared parameterized statements (`?` bindings) across all reads and writes; public views return only anonymized pool totals and latency telemetry. |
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
| Affected File | `lib/security.ts:22`, `lib/vault-service.ts`, `lib/proxy-handler.ts:445` |
| Test Scenario | Upstream HTTP `401` echoing `sk-ant-...`, unauthenticated vault mutation, missing `tosAccepted: true`, `>32 MB` JSON body, or `\r\n` in model ID. |

#### How It Was Fixed
`sanitizeUpstreamError()` replaces `401`/`403` bodies, discards HTML documents, and redacts bearer tokens/key prefixes; `createVaultProvider()` requires verified Google auth and `tosAccepted === true`; `readJsonBodyLimited()` enforces body caps; and `sanitizeHeaderValue()` strips newline/control characters from response headers.

#### Conclusion
**Fix Verified** - Upstream secrets, unauthenticated vault writes, oversized payloads, and CRLF header injections are blocked at entry.
