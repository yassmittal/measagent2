import rateLimit from '@fastify/rate-limit';
import fp from 'fastify-plugin';

/**
 * Off by default and switched on per route (`config.rateLimit`): admin sign-in,
 * against password guessing, and starting a chat turn, against running up the
 * model bill. A global limit would only get in the way of the reads a page
 * makes on load.
 *
 * The plugin applies only the first limiter a request meets, so a route gets
 * one window from it at most. A second window on the same route (a second
 * route config or a `fastify.rateLimit()` hook) is silently skipped.
 *
 * Limits are keyed by client address. Behind a proxy that means Fastify's
 * `trustProxy` has to be on, or every request looks like the proxy.
 */
export default fp(
  async (fastify) => {
    await fastify.register(rateLimit, { global: false });
  },
  { name: 'rate-limit' }
);
