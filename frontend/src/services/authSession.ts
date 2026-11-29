// Recovery from a lost authentication session enforced by the reverse proxy
// (e.g. Authentik forward-auth). See openspec change fix-pwa-expired-auth-recovery.

const GUARD_KEY = 'stalkeer.authRecoveryReloadAt';
export const GUARD_WINDOW_MS = 60_000;

let memoryReloadAt: number | null = null;
let inFlightProbe: Promise<boolean> | null = null;

/** Test helper: reset module state. */
export function resetAuthSessionState(): void {
  memoryReloadAt = null;
  inFlightProbe = null;
  try {
    sessionStorage.removeItem(GUARD_KEY);
  } catch {
    // storage unavailable
  }
}

function readLastReloadAt(): number | null {
  try {
    const raw = sessionStorage.getItem(GUARD_KEY);
    const stored = raw === null ? NaN : Number(raw);
    if (Number.isFinite(stored)) {
      return memoryReloadAt === null ? stored : Math.max(stored, memoryReloadAt);
    }
  } catch {
    // storage unavailable: fall back to memory
  }
  return memoryReloadAt;
}

function recordReload(now: number): void {
  memoryReloadAt = now;
  try {
    sessionStorage.setItem(GUARD_KEY, String(now));
  } catch {
    // storage unavailable: memory fallback already set
  }
}

/** True when a recovery reload is allowed (none within the guard window). */
function guardAllows(now: number): boolean {
  const last = readLastReloadAt();
  return last === null || now - last >= GUARD_WINDOW_MS || now < last;
}

/**
 * Probe /health without following redirects. Resolves true only when the
 * proxy answered with an opaque redirect or 401/403. Network failure = false.
 */
export function probeAuthLost(): Promise<boolean> {
  if (inFlightProbe) return inFlightProbe;
  inFlightProbe = (async () => {
    try {
      const res = await fetch('/health', { redirect: 'manual', cache: 'no-store' });
      return res.type === 'opaqueredirect' || res.status === 401 || res.status === 403;
    } catch {
      return false;
    } finally {
      inFlightProbe = null;
    }
  })();
  return inFlightProbe;
}

/** Probe and, if auth is lost and the guard allows, reload the page. */
export async function recoverIfAuthLost(): Promise<void> {
  const lost = await probeAuthLost();
  if (!lost) return;
  const now = Date.now();
  if (!guardAllows(now)) return;
  recordReload(now);
  window.location.reload();
}

/** fetch() wrapper: same call/return semantics, plus auth-loss recovery. */
export async function apiFetch(...args: Parameters<typeof fetch>): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(...args);
  } catch (err) {
    await recoverIfAuthLost();
    throw err;
  }
  if (res.status === 401 || res.status === 403) {
    await recoverIfAuthLost();
  }
  return res;
}

let initialized = false;

/** Register the foreground re-check once. */
export function initAuthSessionRecovery(): void {
  if (initialized) return;
  initialized = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void recoverIfAuthLost();
    }
  });
}
