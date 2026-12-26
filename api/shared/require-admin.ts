import type { FastifyReply, FastifyRequest } from 'fastify';
import { isAdminRequest } from './identity.js';

/**
 * `onRequest` guard for every admin route except sign-in. Registered once per
 * route plugin so a new admin route is protected by default, and it runs before
 * body parsing and validation so an unauthenticated caller learns nothing about
 * the route's schema.
 */
export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!isAdminRequest(request)) {
    return reply.unauthorized('Admin sign-in required');
  }
}
