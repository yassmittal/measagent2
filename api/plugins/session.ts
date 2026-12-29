import fp from 'fastify-plugin';
import { resolveSessionOwnerId } from '../shared/identity.js';

/**
 * Decides once per request whether its session token is still good, before any
 * route runs. Checking it means a database read, and doing that here keeps
 * `readSessionOwnerId` and `readCaller` synchronous for every handler.
 *
 * Requests without a session token (anonymous visitors, the admin portal,
 * preflights) never reach the database.
 */
export default fp(
  async (fastify) => {
    fastify.decorateRequest('sessionOwnerId', null);

    fastify.addHook('onRequest', async (request) => {
      request.sessionOwnerId = await resolveSessionOwnerId(request);
    });
  },
  { name: 'session', dependencies: ['auth', 'mongodb'] }
);
