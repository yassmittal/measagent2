import type { FastifyRequest } from 'fastify';
import { toDeviceOwnerId } from '../lib/auth/owner-id.js';
import { isCurrentSessionVersion } from '../lib/auth/session-version.js';
import { usersCollection } from './collections.js';
import {
  hasTokenPurpose,
  TOKEN_PURPOSE,
  type TokenPurpose,
} from '../lib/auth/token-purpose.js';

export const DEVICE_ID_HEADER = 'x-device-id';

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const BEARER_PREFIX = 'Bearer ';

export type CallerKind = 'account' | 'device';

export interface Caller {
  ownerId: string;
  kind: CallerKind;
}

interface BearerClaims {
  sub?: unknown;
  purpose?: unknown;
  sessionVersion?: unknown;
}

/** The verified claims of the bearer token, if it was issued here for `purpose`. */
function readBearerClaims(request: FastifyRequest, purpose: TokenPurpose): BearerClaims | null {
  const header = request.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith(BEARER_PREFIX)) return null;

  try {
    const claims = request.server.jwt.verify<BearerClaims>(
      header.slice(BEARER_PREFIX.length).trim()
    );
    return hasTokenPurpose(claims, purpose) ? claims : null;
  } catch {
    // Expired or tampered with. Treated as "not signed in" rather than an
    // error, so a stale token in a long-open tab falls back to anonymous
    // instead of breaking every request the page makes.
    return null;
  }
}

/**
 * The account behind this request's session token, checked against the
 * account's current session version so a revoked token reads as signed out.
 *
 * Async because of that check, so it runs once per request in
 * `plugins/session.ts` and handlers read the answer through
 * `readSessionOwnerId`. A token naming an account that no longer exists is not
 * a session either.
 */
export async function resolveSessionOwnerId(request: FastifyRequest): Promise<string | null> {
  const claims = readBearerClaims(request, TOKEN_PURPOSE.session);
  if (typeof claims?.sub !== 'string' || claims.sub === '') return null;

  const user = await usersCollection(request.server.db).findOne(
    { _id: claims.sub },
    { projection: { sessionVersion: 1 } }
  );
  if (user === null || !isCurrentSessionVersion(claims, user)) return null;

  return claims.sub;
}

export function readSessionOwnerId(request: FastifyRequest): string | null {
  return request.sessionOwnerId;
}

/** The admin portal's token. There is one admin, so the token names no one. */
export function isAdminRequest(request: FastifyRequest): boolean {
  return readBearerClaims(request, TOKEN_PURPOSE.adminSession) !== null;
}

export function readDeviceOwnerId(request: FastifyRequest): string | null {
  const header = request.headers[DEVICE_ID_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  if (typeof value !== 'string' || !DEVICE_ID_PATTERN.test(value)) return null;
  return toDeviceOwnerId(value);
}

export function readCaller(request: FastifyRequest): Caller | null {
  const sessionOwnerId = readSessionOwnerId(request);
  if (sessionOwnerId !== null) return { ownerId: sessionOwnerId, kind: 'account' };

  const deviceOwnerId = readDeviceOwnerId(request);
  if (deviceOwnerId !== null) return { ownerId: deviceOwnerId, kind: 'device' };

  return null;
}
