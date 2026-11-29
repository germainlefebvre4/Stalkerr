# Proposal

## Why

When the reverse-proxy authentication session (Authentik forward-auth via the Traefik ingress middleware) expires, the dashboard installed on an iOS home screen ("Ajouter sur l'écran d'accueil", standalone webview) keeps showing "data could not be fetched" errors, even after the app is force-closed and reopened. It only recovers after several hours. Two defects combine:

- `nginx` serves `index.html` with `Last-Modified`/`ETag` but no `Cache-Control`, so WebKit may serve the SPA shell from its heuristic cache for hours. No navigation reaches the auth proxy, so the proxy never gets a chance to redirect to the login page.
- The frontend never detects the loss of authentication: every `fetch()` is bare, polling errors are swallowed (`.catch(() => {})`), nothing reacts to a 401 / cross-origin redirect, and nothing re-checks on return to the foreground. A standalone iOS webview has no URL bar and no reload gesture, so the user has no way to force a login navigation.

## What Changes

- **Frontend (nginx)**: serve the SPA shell (`/` and the `try_files` fallback to `index.html`) with `Cache-Control: no-cache` so every launch revalidates through the auth proxy; keep long-lived caching for the content-hashed `/assets/` files.
- **Frontend (app)**: add an authentication-loss recovery mechanism:
  - API calls that fail with HTTP 401/403 or a network-level `TypeError` trigger a same-origin probe of `/health` with `redirect: 'manual'`. An opaque redirect (or 401/403) on the probe means the proxy wants a login, and the app reloads the page so the navigation traverses the proxy and lands on the login page.
  - The same probe runs when the page becomes visible again (`visibilitychange`), so a suspended standalone app recovers on foregrounding without waiting for the next poll.
  - A loop guard (at most one recovery reload per time window, stored in `sessionStorage`, resilient to storage being unavailable) prevents reload loops; when it trips, the normal error handling applies.
  - A probe that itself fails at network level (offline) never triggers a reload.
- Optional hardening (not required for the fix): `Cache-Control: no-store` on `/api/v1` responses in the Go API.

No **BREAKING** changes. The Go API never emits 401/403 itself on `/api/v1`, so those statuses can only come from the proxy.

## Capabilities

### New Capabilities
- `frontend-auth-session-recovery`: how the dashboard detects that the upstream authentication session is gone (401/403, cross-origin redirect, network failure confirmed by a probe) and recovers by forcing a top-level navigation, including the foreground re-check and the anti-loop guard.

### Modified Capabilities
- `helm-chart-frontend-integration`: the frontend Nginx container gains cache-control requirements for the SPA shell versus hashed static assets, so reopening the app always revalidates the shell through the ingress/auth layer.

## Impact

- `frontend/nginx.conf`: cache headers per location.
- `frontend/src/services/api.ts`: route all API `fetch` calls through a shared wrapper; new small module for session recovery (probe, reload guard, visibility listener) wired from `frontend/src/main.tsx` or `App.tsx`.
- `frontend/src/services/api.test.ts` and new tests for the recovery module (existing tests stub global `fetch` with plain objects and assert exact call arguments, so call signatures must stay unchanged).
- Optionally `internal/api/api.go` (a `Cache-Control: no-store` middleware on the `/api/v1` group).
- No Helm values or schema change; no new dependency. The ingress must keep applying the auth middleware to `/health` as well as `/` and `/api/v1` (already the case with a single Ingress object).
- Limitation, out of scope: the Authentik login page itself opens in iOS' in-app browser for a standalone web app; its post-login behavior is governed by Authentik configuration.
