import { isIP } from 'node:net';
import { createHash, timingSafeEqual } from 'node:crypto';

export interface AdminSignInKeyInput {
  /** What the api itself sees: the portal's server, or a caller going around it. */
  requestAddress: string;
  configuredSecret: string;
  presentedSecret: string | undefined;
  forwardedAddress: string | undefined;
}

/**
 * Who a sign-in attempt is counted against.
 *
 * The portal's server makes every attempt, so the api alone sees one address
 * and a single guesser would use up everyone's budget. The portal therefore
 * forwards the visitor's address, and the api believes it only when the caller
 * also holds the shared secret — the api is public, so an unauthenticated
 * header would let a guesser pick a fresh address for every attempt.
 *
 * Anything short of that falls back to the address the api saw, which is the
 * strict choice: it can only ever count more attempts together, never fewer.
 */
export function resolveAdminSignInKey(input: AdminSignInKeyInput): string {
  const { requestAddress, configuredSecret, presentedSecret, forwardedAddress } = input;

  if (configuredSecret === '' || presentedSecret === undefined) return requestAddress;
  if (!isSameSecret(presentedSecret, configuredSecret)) return requestAddress;
  if (forwardedAddress === undefined || isIP(forwardedAddress) === 0) return requestAddress;

  return forwardedAddress;
}

/** Digests first, because `timingSafeEqual` refuses buffers of different lengths. */
function isSameSecret(presented: string, configured: string): boolean {
  return timingSafeEqual(sha256(presented), sha256(configured));
}

function sha256(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}
