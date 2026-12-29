import type { FastifyReply, FastifyRequest } from 'fastify';
import { usersCollection } from '../../shared/collections.js';
import { readSessionOwnerId } from '../../shared/identity.js';

/**
 * `DELETE /v1/auth/sessions` — sign the account out on every device, this one
 * included.
 *
 * For a token that may be in someone else's hands: a shared computer, a lost
 * phone, or a script that read it out of the browser. Raising the session
 * version makes every token signed so far fail the check in
 * `resolveSessionOwnerId` on its next request. The next sign-in is signed with
 * the new version.
 */
export async function endAllSessions(
  this: FastifyRequest['server'],
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const ownerId = readSessionOwnerId(request);
  if (ownerId === null) {
    return reply.unauthorized('Not signed in');
  }

  await usersCollection(this.db).updateOne({ _id: ownerId }, { $inc: { sessionVersion: 1 } });
  return reply.code(204).send();
}
