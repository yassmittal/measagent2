'use client';

import type { RelationshipResponse, ThreadMessage } from '@measagent/shared';
import type { AvatarProfile } from '@measagent/shared/avatars';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useRelationship } from '@/hooks/useRelationship';
import { useSpeechPlayback } from '@/hooks/useSpeechPlayback';
import { writeActiveChatId } from '@/lib/active-chat';
import { ApiRequestError } from '@/lib/api-client';
import { SEND_FAILED_MESSAGE, sendMessage } from '@/lib/chat-client';
import { loadInitialThread } from '@/lib/initial-thread';
import { readVoiceMuted, writeVoiceMuted } from '@/lib/voice-preference';
import {
  type ConversationState,
  conversationReducer,
  INITIAL_STATE,
  isPendingMessage,
  isTurnActive,
  pendingMessageId,
} from './conversation-reducer';
import { useSession } from './SessionProvider';

interface ConversationContextValue extends ConversationState {
  /** Who this conversation is with. Read by everything that names them. */
  avatar: AvatarProfile;
  sendOrQueueMessage: (text: string) => void;
  cancelActiveTurn: () => void;
  clearInputError: () => void;
  isMuted: boolean;
  toggleMuted: () => void;
  /** What this avatar remembers about a signed-in visitor; null when signed out or not yet loaded. */
  relationship: RelationshipResponse | null;
  reloadRelationship: () => void;
  forgetThisAvatar: () => Promise<void>;
}

const ConversationContext = createContext<ConversationContextValue | null>(null);

interface ConversationProviderProps {
  avatar: AvatarProfile;
  children: ReactNode;
}

export function ConversationProvider({ avatar, children }: ConversationProviderProps) {
  const [state, dispatch] = useReducer(conversationReducer, INITIAL_STATE);
  const { identityKey, isSignedIn, user } = useSession();
  const { enqueueSpan, stopPlayback } = useSpeechPlayback();

  const [isMuted, setMuted] = useState(false);
  useEffect(() => setMuted(readVoiceMuted()), []);

  const chatIdRef = useRef<string | null>(null);
  chatIdRef.current = state.chat?.id ?? null;

  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const activeTurnRef = useRef<AbortController | null>(null);

  const avatarId = avatar.id;

  useEffect(() => {
    if (identityKey === null) return;

    let cancelled = false;
    dispatch({ type: 'identity_changed' });

    loadInitialThread(avatarId, isSignedIn)
      .then((thread) => {
        if (cancelled) return;
        dispatch({
          type: 'thread_loaded',
          chat: thread?.chat ?? null,
          messages: thread?.messages ?? [],
        });
      })
      .catch(() => {
        if (cancelled) return;
        dispatch({ type: 'thread_loaded', chat: null, messages: [] });
      });

    return () => {
      cancelled = true;
    };
  }, [avatarId, identityKey, isSignedIn]);

  const send = useCallback(
    async (text: string) => {
      const optimisticMessage: ThreadMessage = {
        id: pendingMessageId(),
        role: 'user',
        text,
        status: 'complete',
        at: new Date().toISOString(),
        turnId: null,
        feedback: null,
        isReturnReminder: false,
      };
      dispatch({ type: 'send_started', optimisticMessage });

      stopPlayback();

      const turnController = new AbortController();
      activeTurnRef.current = turnController;

      try {
        await sendMessage({
          avatarId,
          chatId: chatIdRef.current ?? undefined,
          text,
          speak: !isMutedRef.current,
          signal: turnController.signal,
          onEvent: (event) => {
            if (event.type === 'turn_started') writeActiveChatId(avatarId, event.chat.id);
            if (event.type === 'audio_delta') {
              enqueueSpan(event);
              return;
            }
            dispatch({ type: 'stream_event', event });
          },
        });
      } catch (error) {
        if (turnController.signal.aborted) {
          dispatch({ type: 'turn_cancelled', at: new Date().toISOString() });
        } else {
          dispatch({
            type: 'send_failed',
            message:
              error instanceof ApiRequestError ? error.message : SEND_FAILED_MESSAGE,
          });
        }
      } finally {
        if (activeTurnRef.current === turnController) activeTurnRef.current = null;
      }
    },
    [avatarId, enqueueSpan, stopPlayback],
  );

  const isBusy = isTurnActive(state.turn);

  const sendOrQueueMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed === '') return;

      if (isBusy) {
        dispatch({ type: 'message_queued', text: trimmed });
        return;
      }
      void send(trimmed);
    },
    [isBusy, send],
  );

  const { queuedText } = state;
  useEffect(() => {
    if (queuedText === null || isBusy) return;
    void send(queuedText);
  }, [queuedText, isBusy, send]);

  const cancelActiveTurn = useCallback(() => {
    activeTurnRef.current?.abort();
    activeTurnRef.current = null;
    stopPlayback();
  }, [stopPlayback]);

  const clearInputError = useCallback(() => dispatch({ type: 'clear_input_error' }), []);

  const storedUserMessageCount = state.messages.filter(
    (message) => message.role === 'user' && !isPendingMessage(message),
  ).length;
  const { relationship, reloadRelationship, forgetThisAvatar } = useRelationship(
    avatarId,
    isSignedIn,
    user?.consentAcceptedAt != null,
    storedUserMessageCount,
  );

  const toggleMuted = useCallback(() => {
    setMuted((wasMuted) => {
      const muted = !wasMuted;
      writeVoiceMuted(muted);
      if (muted) stopPlayback();
      return muted;
    });
  }, [stopPlayback]);

  const value = useMemo<ConversationContextValue>(
    () => ({
      ...state,
      avatar,
      sendOrQueueMessage,
      cancelActiveTurn,
      clearInputError,
      isMuted,
      toggleMuted,
      relationship,
      reloadRelationship,
      forgetThisAvatar,
    }),
    [
      state,
      avatar,
      sendOrQueueMessage,
      cancelActiveTurn,
      clearInputError,
      isMuted,
      toggleMuted,
      relationship,
      reloadRelationship,
      forgetThisAvatar,
    ],
  );

  return (
    <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>
  );
}

export function useConversation(): ConversationContextValue {
  const value = useContext(ConversationContext);
  if (value === null) {
    throw new Error('useConversation must be used inside a ConversationProvider');
  }
  return value;
}
