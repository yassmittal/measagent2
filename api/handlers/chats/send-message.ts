import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SendMessageRequest, ThreadMessage } from '@measagent/shared';
import type { Db } from 'mongodb';
import { v4 as uuidv4 } from 'uuid';
import { deriveThreadTitle, toThreadMessage, toThreadSummary } from '../../lib/chat/messages.js';
import { type AvatarWithOwner, findAvatarWithOwner } from '../../lib/avatars/avatar-with-owner.js';
import { countServiceChatTurn, spendAccountChatTurn } from '../../lib/chat/chat-budget.js';
import { toAddressKey } from '../../lib/chat/address-key.js';
import { ConcurrentTurnLimit } from '../../lib/chat/concurrent-turns.js';
import { DailyTurnLimit } from '../../lib/chat/daily-turn-limit.js';
import { buildPersonaSystemPrompt } from '../../lib/chat/persona.js';
import { streamReply } from '../../lib/chat/reply-runner.js';
import { buildChatModel, isChatModelConfigured } from '../../services/language-model.js';
import { ChatEventStream } from '../../shared/chat-stream.js';
import { messagesCollection, threadsCollection } from '../../shared/collections.js';
import {
  CHAT_CONCURRENT_TURNS_PER_ADDRESS,
  CHAT_DAILY_TURN_LIMIT_PER_ADDRESS,
  HISTORY_TURN_LIMIT,
  MAX_PROMPT_LENGTH,
} from '../../shared/constants.js';
import type { MessageDoc, ThreadDoc } from '../../shared/documents.js';
import { getErrorMessage } from '../../shared/errors.js';
import { readCaller } from '../../shared/identity.js';
import { createReplyVoice } from './reply-voice.js';
import { prepareTurnMemory } from './turn-memory.js';

/** Per api process, keyed by `toAddressKey`, as the burst limit in front of this route is. */
const concurrentTurns = new ConcurrentTurnLimit(CHAT_CONCURRENT_TURNS_PER_ADDRESS);
const dailyAddressTurns = new DailyTurnLimit(CHAT_DAILY_TURN_LIMIT_PER_ADDRESS);

export async function sendMessage(
  this: FastifyRequest['server'],
  request: FastifyRequest<{ Body: SendMessageRequest }>,
  reply: FastifyReply
): Promise<void> {
  const caller = readCaller(request);
  if (caller === null) {
    return reply.badRequest('Sign in, or send a valid x-device-id header');
  }
  const ownerId = caller.ownerId;

  if (!isChatModelConfigured()) {
    return reply.serviceUnavailable('The language model is not configured');
  }

  const text = request.body.text.trim().slice(0, MAX_PROMPT_LENGTH);
  if (text === '') {
    return reply.badRequest('`text` must not be empty');
  }

  const db = this.db;

  // The request only names the avatar. Everything the model is told about it
  // is read back from the database here, so no field a visitor can send
  // reaches the system prompt.
  const avatarWithOwner = await findAvatarWithOwner(db, { _id: request.body.avatarId });
  if (avatarWithOwner === null) {
    return reply.notFound('Avatar not found');
  }
  const { avatar, owner } = avatarWithOwner;
  if (avatar.availability !== 'live') {
    return reply.conflict(`${owner.name} has paused their avatar`);
  }

  // Cheapest first: the address's day and its streaming slots (in memory), then
  // the account's day, then the whole service's (in MongoDB). The per-minute
  // burst limit already ran before the body was parsed.
  const now = new Date();
  const addressKey = toAddressKey(request.ip);
  if (!dailyAddressTurns.tryCount(addressKey, now)) {
    return reply.tooManyRequests(
      'You have sent as many messages as we can answer from here today. Try again tomorrow.'
    );
  }

  const releaseTurnSlot = concurrentTurns.tryAcquire(addressKey);
  if (releaseTurnSlot === null) {
    return reply.tooManyRequests(
      'You already have replies on the way. Wait for one to finish, then try again.'
    );
  }

  try {
    if (caller.kind === 'account' && !(await spendAccountChatTurn(db, ownerId, now))) {
      return reply.tooManyRequests(
        'You have sent as many messages as we can answer for one account today. Try again tomorrow.'
      );
    }

    const serviceTurns = await countServiceChatTurn(db, now);
    const serviceLimit = this.config.MA_CHAT_DAILY_TURN_LIMIT;
    if (serviceTurns > serviceLimit) {
      // Once, on the turn that crosses it, rather than on every refusal after.
      if (serviceTurns === serviceLimit + 1) {
        this.log.warn({ serviceLimit }, 'Daily chat turn ceiling reached; refusing chat until midnight UTC');
      }
      return reply.serviceUnavailable(
        'The avatars have answered all they can for today. Try again tomorrow.'
      );
    }

    await takeTurn(this, request, reply, ownerId, avatarWithOwner, text);
  } finally {
    releaseTurnSlot();
  }
}

/** One accepted turn: store it, stream the reply, and record how it ended. */
async function takeTurn(
  server: FastifyRequest['server'],
  request: FastifyRequest<{ Body: SendMessageRequest }>,
  reply: FastifyReply,
  ownerId: string,
  avatarWithOwner: AvatarWithOwner,
  text: string
): Promise<void> {
  const db = server.db;
  const { avatar, owner } = avatarWithOwner;

  const thread = await resolveThread(
    db,
    ownerId,
    avatar._id,
    request.body.chatId ?? null,
    text
  );
  if (thread === null) {
    return reply.notFound('Chat not found');
  }

  const history = await loadRecentMessages(db, thread._id);
  const memory = await prepareTurnMemory(server, db, ownerId, avatar._id);

  const now = new Date();
  const turnId = uuidv4();
  const userMessage: MessageDoc = {
    _id: uuidv4(),
    threadId: thread._id,
    userId: ownerId,
    role: 'user',
    text,
    status: 'complete',
    turnId,
    origin: 'turn',
    createdAt: now,
    feedback: null,
    memorizedAt: null,
  };
  const replyMessage: MessageDoc = {
    _id: uuidv4(),
    threadId: thread._id,
    userId: ownerId,
    role: 'assistant',
    text: '',
    status: 'resolving',
    turnId,
    origin: 'turn',
    createdAt: new Date(now.getTime() + 1),
    feedback: null,
    memorizedAt: null,
  };

  await messagesCollection(db).insertMany([userMessage, replyMessage]);
  await touchThread(db, thread._id, replyMessage.createdAt);

  const stream = new ChatEventStream(reply);
  stream.send({
    type: 'turn_started',
    chat: toThreadSummary(thread),
    turnId,
    userMessage: toThreadMessage(userMessage),
    replyMessageId: replyMessage._id,
  });

  const voice = createReplyVoice({
    stream,
    log: server.log,
    turnId,
    enabled: request.body.speak !== false,
  });

  try {
    const result = await streamReply({
      systemPrompt: buildPersonaSystemPrompt(
        { ...avatar, name: owner.name },
        { visitorMemory: memory.visitorMemory }
      ),
      history,
      userPrompt: text,
      model: buildChatModel(),
      onDelta: (delta) => {
        stream.send({ type: 'delta', text: delta });
        voice.speak(delta);
      },
      shouldStop: () => stream.isClosed,
    });

    const finished: MessageDoc = {
      ...replyMessage,
      text: result.text,
      status: result.interrupted ? 'interrupted' : 'complete',
    };
    await messagesCollection(db).updateOne(
      { _id: replyMessage._id },
      { $set: { text: finished.text, status: finished.status } }
    );
    await touchThread(db, thread._id, new Date());

    stream.send({ type: 'turn_completed', message: toThreadMessage(finished) });
    await memory.recordTurn();

    await voice.finish();
  } catch (error) {
    server.log.error(
      { err: error, threadId: thread._id, turnId },
      'Chat turn failed'
    );
    stream.send({
      type: 'turn_failed',
      code: 'model_unavailable',
      message: getErrorMessage(error),
      retryable: true,
    });
  } finally {
    stream.end();
  }
}

async function resolveThread(
  db: Db,
  ownerId: string,
  avatarId: string,
  chatId: string | null,
  firstMessage: string
): Promise<ThreadDoc | null> {
  // Matching the avatar too means a thread id from one avatar cannot be
  // continued on another avatar's page with the second avatar's persona.
  if (chatId !== null) {
    return threadsCollection(db).findOne({ _id: chatId, userId: ownerId, avatarId });
  }

  const now = new Date();
  const thread: ThreadDoc = {
    _id: uuidv4(),
    userId: ownerId,
    avatarId,
    title: deriveThreadTitle(firstMessage),
    createdAt: now,
    updatedAt: now,
    lastMessageAt: now,
  };
  await threadsCollection(db).insertOne(thread);
  return thread;
}

async function loadRecentMessages(db: Db, threadId: string): Promise<ThreadMessage[]> {
  const docs = await messagesCollection(db)
    .find({ threadId })
    .sort({ createdAt: -1 })
    .limit(HISTORY_TURN_LIMIT)
    .toArray();
  return docs.reverse().map(toThreadMessage);
}

async function touchThread(db: Db, threadId: string, at: Date): Promise<void> {
  await threadsCollection(db).updateOne(
    { _id: threadId },
    { $set: { lastMessageAt: at, updatedAt: at } }
  );
}
