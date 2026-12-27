import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiConversation, AiMessage } from '@/domain/ai-chat/AiConversation';
import { useContainer } from '@/infrastructure/di/container';
import { publishAiActiveRun } from '@/presentation/components/ai/aiActiveRun';
import { announceAiConversationsChanged } from './useAiConversations';

function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function sameAiMessage(a: AiMessage, b: AiMessage): boolean {
  return (
    a.id === b.id &&
    a.seq === b.seq &&
    a.role === b.role &&
    a.body === b.body &&
    a.status === b.status &&
    a.runId === b.runId &&
    a.updatedAt === b.updatedAt
  );
}

function mergeMessages(current: AiMessage[], incoming: AiMessage[]): AiMessage[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  let mutated = false;
  for (const message of incoming) {
    const existing = byId.get(message.id);
    if (existing && sameAiMessage(existing, message)) continue;
    byId.set(message.id, existing ? { ...existing, ...message } : message);
    mutated = true;
  }
  if (!mutated && byId.size === current.length) return current;
  return [...byId.values()].sort((a, b) => Number(a.seq) - Number(b.seq));
}

function parseSseMessage(data: string): AiMessage | null {
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as { message?: unknown } | null;
    const candidate = (parsed && typeof parsed === 'object' && 'message' in parsed ? parsed.message : parsed) as Partial<AiMessage> | null;
    if (
      candidate &&
      typeof candidate === 'object' &&
      typeof candidate.id === 'string' &&
      typeof candidate.seq === 'string' &&
      typeof candidate.role === 'string' &&
      typeof candidate.body === 'string' &&
      typeof candidate.status === 'string' &&
      typeof candidate.createdAt === 'string' &&
      typeof candidate.updatedAt === 'string'
    ) {
      return candidate as AiMessage;
    }
  } catch {
    /* non-JSON ping or event payload */
  }
  return null;
}

export function useAiConversation(conversationId: string | null) {
  const { aiConversationRepository } = useContainer();
  const [conversation, setConversation] = useState<AiConversation | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loading, setLoading] = useState(Boolean(conversationId));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastEventId = useRef<string | null>(null);

  const refresh = useCallback(async (quiet = false) => {
    if (!conversationId) {
      setConversation(null);
      setMessages([]);
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const [nextConversation, page] = await Promise.all([
        aiConversationRepository.get(conversationId),
        aiConversationRepository.listMessages(conversationId, { limit: 100 }),
      ]);
      setConversation(nextConversation);
      setMessages((current) => mergeMessages(current, page.items));
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось открыть чат');
    } finally {
      setLoading(false);
    }
  }, [aiConversationRepository, conversationId]);

  useEffect(() => {
    setConversation(null);
    setMessages([]);
    setError(null);
    lastEventId.current = null;
    void refresh();
  }, [conversationId, refresh]);

  useEffect(() => {
    if (!conversationId || typeof EventSource === 'undefined') return;
    let stopped = false;
    let source: EventSource | null = null;
    let pollTimer: number | null = null;
    let retryTimer: number | null = null;
    let throttleTimer: number | null = null;
    let trailingPending = false;
    let lastRefreshAt = 0;
    let retryDelayMs = 2_000;
    const THROTTLE_MS = 200;

    const poll = (): void => {
      if (stopped || document.hidden) return;
      void refresh(true);
    };
    const scheduleRefresh = (): void => {
      if (stopped) return;
      const elapsed = Date.now() - lastRefreshAt;
      if (elapsed >= THROTTLE_MS && throttleTimer === null) {
        lastRefreshAt = Date.now();
        void refresh(true);
        return;
      }
      trailingPending = true;
      if (throttleTimer === null) {
        throttleTimer = window.setTimeout(() => {
          throttleTimer = null;
          if (!stopped && trailingPending) {
            trailingPending = false;
            lastRefreshAt = Date.now();
            void refresh(true);
          }
        }, Math.max(0, THROTTLE_MS - elapsed));
      }
    };
    const startFallbackPoll = (): void => {
      if (pollTimer === null) pollTimer = window.setInterval(poll, 2_500);
    };
    const stopFallbackPoll = (): void => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };
    const connect = (): void => {
      if (stopped) return;
      try {
        source = new EventSource(aiConversationRepository.streamUrl(conversationId, lastEventId.current));
        source.onopen = () => {
          retryDelayMs = 2_000;
          stopFallbackPoll();
        };
        const onEvent = (event: MessageEvent): void => {
          lastEventId.current = event.lastEventId || lastEventId.current;
          const payloadMessage = typeof event.data === 'string' ? parseSseMessage(event.data) : null;
          if (payloadMessage) {
            setMessages((current) => mergeMessages(current, [payloadMessage]));
            return;
          }
          scheduleRefresh();
        };
        source.onmessage = onEvent;
        source.addEventListener('ai-conversation', onEvent as EventListener);
        source.onerror = () => {
          source?.close();
          source = null;
          startFallbackPoll();
          if (!stopped && retryTimer === null) {
            const delay = retryDelayMs;
            retryDelayMs = Math.min(retryDelayMs * 2, 30_000);
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              connect();
            }, delay);
          }
        };
      } catch {
        startFallbackPoll();
      }
    };
    connect();

    return () => {
      stopped = true;
      source?.close();
      stopFallbackPoll();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (throttleTimer !== null) window.clearTimeout(throttleTimer);
    };
  }, [aiConversationRepository, conversationId, refresh]);

  const awaitingReply = messages.some(message => message.role === 'assistant' && (message.status === 'queued' || message.status === 'running'));
  useEffect(() => {
    if (!conversationId || !awaitingReply) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [conversationId, awaitingReply, refresh]);

  // Композер рендерится вне этого хука, но кнопке «Стоп» нужен именно живой ран,
  // а не флаг `sending` (он гаснет сразу после POST, задолго до конца генерации).
  useEffect(() => {
    if (!conversationId) return;
    const active = messages.find((message) => message.role === 'assistant'
      && (message.status === 'queued' || message.status === 'running')
      && message.runId);
    publishAiActiveRun(conversationId, active?.runId ?? null);
    return () => publishAiActiveRun(conversationId, null);
  }, [conversationId, messages]);

  const send = useCallback(async (body: string, mode: 'chat' | 'studio_plan' = 'chat') => {
    if (!conversationId || !body.trim() || sending) return;
    const cleanBody = body.trim();
    const clientRequestId = createClientRequestId();
    const optimisticId = `optimistic:${clientRequestId}`;
    const optimisticAssistantId = `optimistic-assistant:${clientRequestId}`;
    const now = new Date().toISOString();
    setSending(true);
    setMessages((current) => [
      ...current,
      {
        id: optimisticId,
        conversationId,
        seq: `${Number.MAX_SAFE_INTEGER - 1}`,
        role: 'user',
        body: cleanBody,
        status: 'completed',
        runId: null,
        parentMessageId: null,
        clientRequestId,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: optimisticAssistantId,
        conversationId,
        seq: `${Number.MAX_SAFE_INTEGER}`,
        role: 'assistant',
        body: '',
        status: 'queued',
        runId: null,
        parentMessageId: optimisticId,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    try {
      const result = await aiConversationRepository.sendMessage(conversationId, {
        body: cleanBody,
        clientRequestId,
        mode,
        expectedConversationVersion: conversation?.version,
      });
      setConversation(result.conversation);
      setMessages((current) => mergeMessages(
        current.filter((message) => message.id !== optimisticId && message.id !== optimisticAssistantId),
        [result.userMessage, result.assistantMessage],
      ));
      setError(null);
      announceAiConversationsChanged();
    } catch (reason) {
      setMessages((current) => current.filter((message) => message.id !== optimisticId && message.id !== optimisticAssistantId));
      setError(reason instanceof Error ? reason.message : 'Не удалось отправить сообщение');
      throw reason;
    } finally {
      setSending(false);
    }
  }, [aiConversationRepository, conversation, conversationId, sending]);

  return { conversation, messages, loading, sending, error, refresh, send, setConversation };
}
