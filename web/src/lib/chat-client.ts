import type {
  ChatStreamEvent,
  ListThreadsResponse,
  LoadThreadResponse,
  SendMessageRequest,
  ThreadSummary,
} from '@measagent/shared';
import {
  API_BASE_URL,
  ApiRequestError,
  apiIdentityHeaders,
  apiJsonHeaders,
  readApiErrorMessage,
} from './api-client';

export async function loadThread(chatId: string): Promise<LoadThreadResponse | null> {
  const response = await fetch(`${API_BASE_URL}/v1/chats/${chatId}`, {
    headers: apiIdentityHeaders(),
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new ApiRequestError('Could not load the conversation', response.status);
  }

  return (await response.json()) as LoadThreadResponse;
}

export async function listThreads(avatarId: string): Promise<ThreadSummary[]> {
  const query = new URLSearchParams({ avatarId });
  const response = await fetch(`${API_BASE_URL}/v1/chats?${query}`, {
    headers: apiIdentityHeaders(),
  });

  if (!response.ok) {
    throw new ApiRequestError('Could not load your conversations', response.status);
  }

  return ((await response.json()) as ListThreadsResponse).chats;
}

export const SEND_FAILED_MESSAGE = 'That message did not get through. Try again.';

/**
 * What to tell the visitor when the api turns a message away. A 429 is one of
 * the chat limits, and its message is written for the visitor (too fast, or
 * done for today), so it is shown as it is. A 503 can also be the api
 * reporting its own setup, which is not for visitors, so it gets a fixed line.
 */
async function describeSendRefusal(response: Response): Promise<string> {
  if (response.status === 429) return readApiErrorMessage(response, SEND_FAILED_MESSAGE);
  if (response.status === 503)
    return 'The avatars can’t answer right now. Try again later.';
  return SEND_FAILED_MESSAGE;
}

export interface SendMessageOptions extends SendMessageRequest {
  onEvent: (event: ChatStreamEvent) => void;
  signal?: AbortSignal;
}

export async function sendMessage(options: SendMessageOptions): Promise<void> {
  const { onEvent, signal, ...body } = options;

  const response = await fetch(`${API_BASE_URL}/v1/chats`, {
    method: 'POST',
    headers: apiJsonHeaders(),
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || response.body === null) {
    throw new ApiRequestError(await describeSendRefusal(response), response.status);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += value;

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const payload = frame
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trim())
        .join('');

      if (payload === '' || payload === '[DONE]') continue;

      try {
        onEvent(JSON.parse(payload) as ChatStreamEvent);
      } catch {
        // A frame we cannot parse is a bug on the wire, not a reason to tear
        // down a turn that is otherwise streaming fine.
      }
    }
  }
}
