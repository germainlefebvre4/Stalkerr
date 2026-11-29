# Design

## Context

Authentication is not implemented by Stalkeer: it is delegated to a forward-auth proxy (Authentik outpost) attached to the Traefik Ingress through a middleware annotation (see `charts/stalkerr/README.md`). The single Ingress object routes `/`, `/api/v1` and `/health`, so the middleware applies to all three. When the proxy session is gone, any request receives a `302` to the identity provider's domain (or a `401`, depending on outpost mode).

Current frontend behavior (see proposal.md - Why): all API calls go through bare `fetch()` in `frontend/src/services/api.ts`; a cross-origin redirect makes `fetch` reject with a `TypeError`; `useHealthAndStats` polls every 10 s and swallows errors; nothing triggers a top-level navigation. The Go API never returns 401/403 on `/api/v1` itself, so those statuses can only originate from the proxy. The nginx config has no cache headers, so `index.html` is subject to heuristic caching.

Existing tests stub the global `fetch` with plain objects (`{ ok, json }`) and assert exact call arguments (e.g. `toHaveBeenCalledWith('/api/v1/...', { method, headers, body })`).

## Goals / Non-Goals

**Goals:**
- Any app launch revalidates the SPA shell through the auth proxy.
- A live app (foreground or resumed) recovers from an expired session by itself.
- No reload loops, no false positives when offline or when the failure is not auth related.

**Non-Goals:**
- Implementing authentication or token refresh in Stalkeer.
- Adding a web app manifest or service worker.
- Influencing the Authentik login UX on iOS standalone (in-app browser behavior), or Authentik session/cookie lifetimes.

## Decisions

**D1. Confirm auth loss with a `/health` probe (`redirect: 'manual'`) rather than infer it from the failing call.**
A cross-origin redirect followed by `fetch` rejects with an opaque `TypeError`, indistinguishable from being offline. A same-origin probe with `redirect: 'manual'` resolves with `type === 'opaqueredirect'` when the proxy redirects, which is an unambiguous signal. A probe that rejects means offline, so no reload.
*Alternatives:* (a) `redirect: 'manual'` on every API call: changes every call signature and breaks the existing exact-argument test assertions, and complicates normal responses. (b) Reload on any `TypeError`: would reload when merely offline, giving a blank page in a standalone webview. (c) Parse HTML login page from a 200: the CORS-blocked redirect never yields a readable body.

**D2. Single wrapper module, API calls routed through it.**
Add a small module (e.g. `frontend/src/services/authSession.ts`) exposing the probe, the reload guard and the visibility listener, and an `apiFetch(input, init)` used by `api.ts` in place of `fetch`. `apiFetch` calls `fetch(input, init)` unchanged (so existing tests' call-argument assertions hold), and only on a 401/403 response or a rejected promise runs the probe. After a failed probe verdict the original response/error is surfaced unchanged, so existing error handling and toasts are preserved.

**D3. Recovery action is `window.location.reload()`.**
A reload is a top-level navigation that traverses Traefik and the outpost, which then redirects to the login flow and returns to the app afterwards. This is the minimal mechanism that works in standalone mode where there is no URL bar.

**D4. Foreground re-check via `visibilitychange`.**
One document-level listener runs the probe when `document.visibilityState` becomes `visible`. It is registered once at startup (`main.tsx`). This recovers a suspended webview immediately rather than at the next 10 s poll, and avoids touching every data hook.

**D5. Loop guard in `sessionStorage` with a 60 s window.**
Key stores the timestamp of the last recovery reload; a second recovery within 60 s is skipped and the normal error path runs. Reads/writes are wrapped in `try/catch`, falling back to an in-memory flag (one reload per page load). `sessionStorage` is per-webview-session, which is the right scope: a reload keeps it, a force-quit clears it. Concurrent probes (several failing hooks at once) are de-duplicated with a single in-flight probe promise.

**D6. nginx cache headers.**
`location /` (including the `try_files` fallback to `index.html`) gets `add_header Cache-Control "no-cache"`; a dedicated `location /assets/` gets `Cache-Control: public, max-age=31536000, immutable` (Vite emits content-hashed filenames there). Because `add_header` is not inherited into a location that declares its own, each location declares its header explicitly.

**D7. Optional: `Cache-Control: no-store` on `/api/v1` (Go).**
A small Gin middleware on the `v1` group. It is hardening against intermediary caching of API responses; the fix does not depend on it, so it is an optional task.

## Risks / Trade-offs

- [Probe `/health` is not behind the auth middleware in some deployment] → The probe returns 200 and no recovery happens; the original error surfaces as today. Documented assumption: one Ingress, middleware on the whole host.
- [Reload loop if login redirects back to a state that still fails] → D5 guard (60 s window); after it trips the user sees the normal error toasts.
- [Unsaved UI state lost on reload] → Acceptable: the app is read-mostly; active tab and filters already persist (`localStorage` / URL state).
- [`no-cache` adds one conditional request per launch] → Negligible (`304`), and it is the point of the fix; assets stay immutable.
- [iOS in-app browser for the IdP] → Out of scope; may need Authentik-side configuration.
- [Probe flapping on a transient proxy 5xx] → Only opaque redirect or 401/403 count as auth loss; 5xx does not.

## Migration Plan

Frontend-only change shipped with the next frontend image. No config or values change. Rollback is reverting the image. Users on iOS may need one launch after upgrade for the new `no-cache` header to apply to a previously heuristically cached shell; force-quitting the app does not clear that cache, so on first deploy an old cached shell may persist until its heuristic freshness expires (removing and re-adding the home-screen shortcut clears it immediately).
