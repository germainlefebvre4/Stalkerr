import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GUARD_WINDOW_MS,
  apiFetch,
  initAuthSessionRecovery,
  probeAuthLost,
  recoverIfAuthLost,
  resetAuthSessionState,
} from './authSession';

const reload = vi.fn();

beforeEach(() => {
  resetAuthSessionState();
  reload.mockClear();
  vi.stubGlobal('location', { ...window.location, reload });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('probeAuthLost', () => {
  it.each([
    ['opaque redirect', { type: 'opaqueredirect', status: 0 }, true],
    ['401', { type: 'basic', status: 401 }, true],
    ['403', { type: 'basic', status: 403 }, true],
    ['200', { type: 'basic', status: 200 }, false],
    ['5xx', { type: 'basic', status: 502 }, false],
  ])('%s', async (_n, res, expected) => {
    const f = vi.fn().mockResolvedValue(res);
    vi.stubGlobal('fetch', f);
    expect(await probeAuthLost()).toBe(expected);
    expect(f).toHaveBeenCalledWith('/health', { redirect: 'manual', cache: 'no-store' });
  });

  it('offline (rejected probe) is not lost', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await probeAuthLost()).toBe(false);
  });

  it('de-duplicates concurrent probes', async () => {
    const f = vi.fn().mockResolvedValue({ type: 'basic', status: 200 });
    vi.stubGlobal('fetch', f);
    await Promise.all([probeAuthLost(), probeAuthLost()]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('loop guard', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ type: 'opaqueredirect', status: 0 }));
  });

  it('blocks a second reload within the window and allows after it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    await recoverIfAuthLost();
    expect(reload).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_000_000 + GUARD_WINDOW_MS - 1);
    await recoverIfAuthLost();
    expect(reload).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_000_000 + GUARD_WINDOW_MS + 1);
    await recoverIfAuthLost();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('works when storage throws (one reload per page load)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    await recoverIfAuthLost();
    await recoverIfAuthLost();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('apiFetch', () => {
  it('passes args through and never probes on success', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', f);
    const res = await apiFetch('/api/v1/x', { method: 'POST' });
    expect(res).toEqual({ ok: true, status: 200 });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith('/api/v1/x', { method: 'POST' });
  });

  it('401 with lost auth reloads and returns the original response', async () => {
    const r401 = { ok: false, status: 401 };
    const f = vi
      .fn()
      .mockResolvedValueOnce(r401)
      .mockResolvedValueOnce({ type: 'opaqueredirect', status: 0 });
    vi.stubGlobal('fetch', f);
    expect(await apiFetch('/api/v1/x')).toBe(r401);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('401 with healthy probe does not reload', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({ type: 'basic', status: 200 });
    vi.stubGlobal('fetch', f);
    await apiFetch('/api/v1/x');
    expect(reload).not.toHaveBeenCalled();
  });

  it('rejection probes, reloads when lost, and rethrows the original error', async () => {
    const err = new TypeError('Load failed');
    const f = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({ type: 'opaqueredirect', status: 0 });
    vi.stubGlobal('fetch', f);
    await expect(apiFetch('/api/v1/x')).rejects.toBe(err);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('offline rejection does not reload', async () => {
    const err = new TypeError('offline');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(err));
    await expect(apiFetch('/api/v1/x')).rejects.toBe(err);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('initAuthSessionRecovery', () => {
  it('re-checks on visibilitychange (reload if lost, not if valid)', async () => {
    const f = vi.fn().mockResolvedValue({ type: 'basic', status: 200 });
    vi.stubGlobal('fetch', f);
    initAuthSessionRecovery();
    initAuthSessionRecovery(); // idempotent

    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();

    f.mockResolvedValue({ type: 'opaqueredirect', status: 0 });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(f).toHaveBeenCalledTimes(2);
  });
});
