import type { UserDoc } from '../../shared/documents.js';

/**
 * A session token is a signature, so on its own it stays good until it expires,
 * which is 30 days for a token someone copied out of a browser. Each account
 * therefore carries a version that every token is signed with. Raising it ends
 * every token signed before, on every device, without keeping a list of them.
 *
 * Absent on accounts and tokens from before versions existed, and absent reads
 * as 0 on both sides, so those tokens keep working until the first revocation.
 */
export function readSessionVersion(user: Pick<UserDoc, 'sessionVersion'>): number {
  return user.sessionVersion ?? 0;
}

export function readTokenSessionVersion(claims: { sessionVersion?: unknown }): number {
  return typeof claims.sessionVersion === 'number' ? claims.sessionVersion : 0;
}

export function isCurrentSessionVersion(
  claims: { sessionVersion?: unknown },
  user: Pick<UserDoc, 'sessionVersion'>
): boolean {
  return readTokenSessionVersion(claims) === readSessionVersion(user);
}
