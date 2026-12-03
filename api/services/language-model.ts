import { ChatOpenAI } from '@langchain/openai';
import { DEFAULT_CHAT_MODEL, OPENROUTER_MODEL_IDS } from '../shared/constants.js';

/**
 * Amazon Bedrock's OpenAI-compatible gateway. Every model in
 * `BEDROCK_MODELS` is served from this one base URL against the Bedrock API
 * key, so `ChatOpenAI` is the client for all of them — there is no per-provider
 * SDK to install.
 *
 * Overridable so the service can be pointed at any OpenAI-compatible endpoint
 * — a local stub in tests, or a different gateway — without a code change.
 */
const DEFAULT_BEDROCK_BASE_URL = 'https://bedrock-mantle.us-east-1.api.aws/v1';

/**
 * OpenRouter is the stand-in for when the Bedrock key stops working. It speaks
 * the same OpenAI protocol and serves the same models, only under other names,
 * so setting `OPENROUTER_API_KEY` switches every model call over without
 * touching a caller. It wins over Bedrock while set, so unsetting it is the way back.
 */
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

const bedrockBaseUrl = (): string =>
  process.env.BEDROCK_BASE_URL || DEFAULT_BEDROCK_BASE_URL;

const isOpenRouterSelected = (): boolean => Boolean(process.env.OPENROUTER_API_KEY);

const DEFAULT_MODEL_PARAMS = Object.freeze({
  temperature: 0.6,
  maxTokens: 2048,
  maxRetries: 2,
});

export interface ChatModelOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  maxRetries?: number;
}

export function isChatModelConfigured(): boolean {
  return isOpenRouterSelected() || Boolean(process.env.BEDROCK_API_KEY);
}

/** Build the conversational model that speaks as the avatar. */
export function buildChatModel(options: ChatModelOptions = {}): ChatOpenAI {
  const {
    model = DEFAULT_CHAT_MODEL,
    temperature = DEFAULT_MODEL_PARAMS.temperature,
    maxTokens = DEFAULT_MODEL_PARAMS.maxTokens,
    maxRetries = DEFAULT_MODEL_PARAMS.maxRetries,
  } = options;

  const params = { temperature, maxTokens, maxRetries, streaming: true };

  if (isOpenRouterSelected()) {
    return new ChatOpenAI({
      ...params,
      model: OPENROUTER_MODEL_IDS[model] ?? model,
      apiKey: process.env.OPENROUTER_API_KEY,
      configuration: { baseURL: OPENROUTER_BASE_URL },
    });
  }

  const apiKey = process.env.BEDROCK_API_KEY;
  if (!apiKey) {
    throw new Error('Neither OPENROUTER_API_KEY nor BEDROCK_API_KEY is configured');
  }

  return new ChatOpenAI({
    ...params,
    model,
    apiKey,
    configuration: { baseURL: bedrockBaseUrl() },
  });
}

export { DEFAULT_BEDROCK_BASE_URL, bedrockBaseUrl };
