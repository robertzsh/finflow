import { describe, it, expect, beforeEach, vi } from 'vitest';

// The lock screen's fingerprint key must open the app only after the device authenticator has
// verified the user. It used to call unlock(settings.pin), which always succeeded.
const biometric = vi.hoisted(() => ({
  verifyBiometric: vi.fn(async (_id: string) => false),
  registerBiometric: vi.fn(async (_name: string): Promise<string | null> => null),
}));
vi.mock('@/lib/biometric', () => biometric);
vi.mock('@/lib/db', () => ({ loadData: vi.fn(async () => null), saveData: vi.fn(async () => {}), clearData: vi.fn(async () => {}) }));

async function lockedStore(settings: Record<string, unknown>) {
  const { useStore } = await import('@/store/useStore');
  const s = useStore.getState();
  useStore.setState({ locked: true, settings: { ...s.settings, pinEnabled: true, pin: '4821', ...settings } });
  return useStore;
}

beforeEach(() => {
  vi.resetModules();
  biometric.verifyBiometric.mockReset().mockResolvedValue(false);
  biometric.registerBiometric.mockReset().mockResolvedValue(null);
  const ls: Record<string, string> = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k in ls ? ls[k] : null),
    setItem: (k: string, v: string) => { ls[k] = v; },
    removeItem: (k: string) => { delete ls[k]; },
  });
});

describe('biometric unlock', () => {
  it('stays locked when the authenticator does not verify the user', async () => {
    const store = await lockedStore({ biometric: true, biometricCredId: 'cred-1' });
    expect(await store.getState().unlockWithBiometric()).toBe(false);
    expect(biometric.verifyBiometric).toHaveBeenCalledWith('cred-1');
    expect(store.getState().locked).toBe(true);
  });

  it('unlocks once the authenticator verifies the user', async () => {
    biometric.verifyBiometric.mockResolvedValue(true);
    const store = await lockedStore({ biometric: true, biometricCredId: 'cred-1' });
    expect(await store.getState().unlockWithBiometric()).toBe(true);
    expect(store.getState().locked).toBe(false);
  });

  it('never unlocks without a registered credential (the old setting was a bare flag)', async () => {
    biometric.verifyBiometric.mockResolvedValue(true);
    const store = await lockedStore({ biometric: true, biometricCredId: undefined });
    expect(await store.getState().unlockWithBiometric()).toBe(false);
    expect(biometric.verifyBiometric).not.toHaveBeenCalled();
    expect(store.getState().locked).toBe(true);
  });

  it('turns on only when a credential was registered, and forgets it when turned off', async () => {
    const store = await lockedStore({ biometric: false });
    expect(await store.getState().setBiometric(true)).toBe(false);
    expect(store.getState().settings.biometric).toBe(false);

    biometric.registerBiometric.mockResolvedValue('cred-2');
    expect(await store.getState().setBiometric(true)).toBe(true);
    expect(store.getState().settings).toMatchObject({ biometric: true, biometricCredId: 'cred-2' });

    await store.getState().setBiometric(false);
    expect(store.getState().settings.biometric).toBe(false);
    expect(store.getState().settings.biometricCredId).toBeUndefined();
  });
});
