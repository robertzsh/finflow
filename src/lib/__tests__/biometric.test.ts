import { describe, it, expect, afterEach, vi } from 'vitest';
import { registerBiometric, verifyBiometric, userVerified, biometricAvailable } from '@/lib/biometric';

// authenticatorData: 32-byte rpIdHash, then the flags byte, then a 4-byte counter.
function authData(flags: number) {
  const d = new Uint8Array(37);
  d[32] = flags;
  return d.buffer;
}

function stubWebAuthn(opts: { available?: boolean; create?: unknown; get?: unknown } = {}) {
  const create = vi.fn(async () => opts.create);
  const get = typeof opts.get === 'function' ? vi.fn(opts.get as () => Promise<unknown>) : vi.fn(async () => opts.get);
  vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: async () => opts.available ?? true });
  vi.stubGlobal('navigator', { credentials: { create, get } });
  return { create, get };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('userVerified', () => {
  it('needs the UV flag, not just user presence', () => {
    expect(userVerified(authData(0x05))).toBe(true);  // UP + UV
    expect(userVerified(authData(0x01))).toBe(false); // UP only
    expect(userVerified(new Uint8Array(10).buffer)).toBe(false);
  });
});

describe('verifyBiometric', () => {
  it('passes only when the authenticator verified the user', async () => {
    stubWebAuthn({ get: { response: { authenticatorData: authData(0x05) } } });
    expect(await verifyBiometric('AQID')).toBe(true);
    stubWebAuthn({ get: { response: { authenticatorData: authData(0x01) } } });
    expect(await verifyBiometric('AQID')).toBe(false);
  });

  it('fails closed when the prompt is cancelled or nothing comes back', async () => {
    stubWebAuthn({ get: async () => { throw new DOMException('cancelled', 'NotAllowedError'); } });
    expect(await verifyBiometric('AQID')).toBe(false);
    stubWebAuthn({ get: null });
    expect(await verifyBiometric('AQID')).toBe(false);
  });

  it('asks for this device credential with user verification required', async () => {
    const rawId = new Uint8Array([250, 251, 252, 253, 254]).buffer; // bytes that need - and _ in base64url
    const { get } = stubWebAuthn({ create: { rawId }, get: { response: { authenticatorData: authData(0x05) } } });
    const id = await registerBiometric('Member');
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    await verifyBiometric(id!);
    const opts = (get.mock.calls[0] as unknown as [CredentialRequestOptions])[0].publicKey!;
    expect(opts.userVerification).toBe('required');
    expect([...(opts.allowCredentials![0].id as Uint8Array)]).toEqual([250, 251, 252, 253, 254]);
  });
});

describe('registerBiometric', () => {
  it('registers a platform credential that requires user verification', async () => {
    const { create } = stubWebAuthn({ create: { rawId: new Uint8Array([1, 2, 3]).buffer } });
    expect(await registerBiometric('Member')).toBe('AQID');
    const opts = (create.mock.calls[0] as unknown as [CredentialCreationOptions])[0].publicKey!;
    expect(opts.authenticatorSelection).toMatchObject({ authenticatorAttachment: 'platform', userVerification: 'required' });
  });

  it('returns null when the device has no platform authenticator or the user cancels', async () => {
    const { create } = stubWebAuthn({ available: false });
    expect(await biometricAvailable()).toBe(false);
    expect(await registerBiometric('Member')).toBeNull();
    expect(create).not.toHaveBeenCalled();
    stubWebAuthn({ create: null });
    expect(await registerBiometric('Member')).toBeNull();
  });
});
