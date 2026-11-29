# Tasks

## 1. nginx cache headers

- [x] 1.1 In `frontend/nginx.conf`, add `Cache-Control: no-cache` on `location /` (covering the `try_files` fallback to `index.html`) and a `location /assets/` block with `Cache-Control: public, max-age=31536000, immutable`; verify by building the frontend image, running it, and checking with `curl -sI http://localhost:8080/`, `curl -sI http://localhost:8080/some/route` (both `no-cache`) and `curl -sI http://localhost:8080/assets/<hashed-file>` (immutable).
- [x] 1.2 Verify the container still starts under the chart's non-root security context (`docker run` the image as UID 1000, check it reaches ready and serves `/`), so the existing non-root requirement of `helm-chart-frontend-integration` still holds.

## 2. Auth session recovery module

- [x] 2.1 Create `frontend/src/services/authSession.ts` with the `/health` probe (`fetch('/health', { redirect: 'manual', cache: 'no-store' })`, verdict = `type === 'opaqueredirect'` or status 401/403; network rejection = not lost), a single in-flight probe promise, and the 60 s loop guard in `sessionStorage` with `try/catch` and in-memory fallback; verify with unit tests in `authSession.test.ts` covering: opaque redirect, 401, 403, 200, 5xx, offline (rejected probe), guard blocks a second reload within 60 s, guard allows after 60 s, storage throwing.
- [x] 2.2 Add `apiFetch(input, init)` that calls `fetch(input, init)` unchanged, and on a 401/403 response or a rejected fetch runs the probe and, if auth is lost and the guard allows, calls `window.location.reload()`; the original response/error is always returned/rethrown to the caller. Verify with unit tests: success path never probes, 401 and rejection probe, reload called only on a lost verdict, original error preserved.
- [x] 2.3 Add the foreground re-check (`visibilitychange` listener running the probe when the page becomes visible), exported as an `initAuthSessionRecovery()` function registered once from `frontend/src/main.tsx`; verify with a unit test that dispatching `visibilitychange` while visible triggers the probe and, on an opaque redirect, a reload, and that a valid session does not reload.

## 3. Wire the API client

- [x] 3.1 Replace every bare `fetch(` in `frontend/src/services/api.ts` with `apiFetch(`, keeping URLs and init objects identical; verify `npm test` in `frontend/` passes with the existing `api.test.ts` / hook tests unchanged (they assert exact `fetch` call arguments), and `grep -n "fetch(" frontend/src/services/api.ts` shows only `apiFetch(`.
- [x] 3.2 Add an `api.test.ts` case showing an API call that fails with 401 and a lost-auth probe triggers a reload while still rejecting with the original error, and one where the probe succeeds and no reload occurs; verify `npm test` passes.
- [x] 3.3 Verify `npm run lint` and `npm run build` (tsc + vite) pass in `frontend/`.

## 4. Optional hardening

- [x] 4.1 (Optional) Add a Gin middleware setting `Cache-Control: no-store` on the `/api/v1` group in `internal/api/api.go`, with a Go test asserting the header on a `/api/v1` response (`go test ./internal/api/...`).

## 5. End-to-end verification

- [ ] 5.1 Against a deployment with the Authentik outpost (or a local stub proxy returning `302` to another origin for unauthenticated requests), expire the session and verify: opening the home-screen app lands on the login flow, a backgrounded-then-resumed app recovers on foregrounding, and an offline device shows the normal error state without reloading; record the result in the PR description.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
