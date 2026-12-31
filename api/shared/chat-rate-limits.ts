import type { RateLimitOptions } from '@fastify/rate-limit';
import { CHAT_RATE_LIMIT_PER_MINUTE } from './constants.js';

/**
 * The per-address burst limit on starting a chat turn, as `@fastify/rate-limit`
 * route config. The message is shown to the visitor as it is, so it is plain
 * copy.
 *
 * It is the only limiter from that plugin on the route, and must stay so: the
 * plugin applies just the first limiter a request meets and skips any other,
 * whether a second route config or an extra `fastify.rateLimit()` hook. The
 * daily per-address count is `lib/chat/daily-turn-limit.ts` for that reason.
 */
export const CHAT_BURST_RATE_LIMIT: RateLimitOptions = Object.freeze({
  ...CHAT_RATE_LIMIT_PER_MINUTE,
  errorResponseBuilder: () => ({
    statusCode: 429,
    error: 'Too Many Requests',
    message: 'That is a lot of messages in a short time. Wait a minute, then try again.',
  }),
});
