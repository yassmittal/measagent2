import type { FastifyInstance } from 'fastify';
import type { ListThreadsQuery, SendMessageRequest } from '@measagent/shared';
import { listThreads } from '../../../handlers/chats/list-threads.js';
import { loadThread } from '../../../handlers/chats/load-thread.js';
import { sendMessage } from '../../../handlers/chats/send-message.js';
import { CHAT_BURST_RATE_LIMIT } from '../../../shared/chat-rate-limits.js';
import schemas from './schemas.js';

export default async function chatRoutes(fastify: FastifyInstance): Promise<void> {
  // Runs before the body is parsed, so a refused turn costs nothing. The other
  // chat limits are in the handler.
  fastify.post<{ Body: SendMessageRequest }>(
    '/',
    { schema: schemas.sendMessage, config: { rateLimit: CHAT_BURST_RATE_LIMIT } },
    sendMessage
  );

  fastify.get<{ Querystring: ListThreadsQuery }>(
    '/',
    { schema: schemas.listThreads },
    listThreads
  );

  fastify.get<{ Params: { chatId: string } }>(
    '/:chatId',
    { schema: schemas.loadThread },
    loadThread
  );
}
