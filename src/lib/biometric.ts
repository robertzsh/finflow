// Biometric unlock (Face ID, Touch ID, Windows Hello…) through WebAuthn platform authenticators.
//
// There is no server here to check a signature, so this is a local gate like the PIN: the lock
// opens only after the device's own authenticator has verified the user (biometric or device
// passcode). Enabling it registers a credential on this device; unlocking asks for that
// credential with user verification required, and checks the authenticator's "user verified" flag.

const toB64Url = (buf: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromB64Url = (s: string): Uint8Array<ArrayBuffer> => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** authenticatorData = rpIdHash (32 bytes) · flags (1 byte) · signCount (4 bytes) …; UV is flag bit 2. */
export function userVerified(authenticatorData: ArrayBuffer): boolean {
  const data = new Uint8Array(authenticatorData);
  return data.length >= 37 && (data[32] & 0x04) !== 0;
}

/** Whether this device has a platform authenticator that can verify the user. */
export async function biometricAvailable(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== 'undefined'
      && typeof navigator !== 'undefined' && !!navigator.credentials
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { return false; }
}

/** Register a credential on this device. Returns its id, or null if unsupported or cancelled. */
export async function registerBiometric(name: string): Promise<string | null> {
  if (!(await biometricAvailable())) return null;
  try {
    const label = name.trim() || 'FinFlow';
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: 'FinFlow' },
        user: { id: randomBytes(16), name: label, displayName: label },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        attestation: 'none',
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null;
    return cred ? toB64Url(cred.rawId) : null;
  } catch { return null; }
}

/** Ask the authenticator to verify the user with this device's credential. True only if it did. */
export async function verifyBiometric(credentialId: string): Promise<boolean> {
  try {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: fromB64Url(credentialId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    }) as PublicKeyCredential | null;
    if (!cred) return false;
    return userVerified((cred.response as AuthenticatorAssertionResponse).authenticatorData);
  } catch { return false; }
}
