'use client';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import InnerHeader from './components/InnerHeader';
import './style.scss';
import { type UIMessage } from 'ai';
import HALoading from '@/components/common/HALoading';
import emitter from '@/lib/mitt';
import ChatBottom from '../AIWritingHome/components/ChatBottom';
import { useHaChat } from '@/hooks/common/useHaChat';
import { checkDuplicate } from '@/hooks/common/useOneRequest';
import PostingBox from './components/PostingBox';
import { infoMessage } from '@/utils/message_reminder';
import type { AiMissionDetail } from '@/models/ai-mission';
import http from '@/lib/http';
import type { ResponseData } from '@/types/response';
import { useAIChatStream } from '@/hooks/common/useAIChatStream';
import { mergeChatMessagesForHydration } from '@/lib/ai/snapshot';
import { invalidateChatMissionCache } from '@/lib/chat-mission-cache';
import ChatMessageItem from './components/ChatMessageItem';
import {
  collectMessageTimes,
  getMessageTime,
  getRenderableBlocks,
  type ChatDisplayMessage,
  type RenderablePart,
} from './message';
import { createSingleRafScheduler } from '@/utils/singleRafScheduler';

interface AiChatProps {
  id: string;
}

const DEFAULT_CONVERSATION_TITLES = new Set(['新对话', '新建对话', '新建文档']);
const TITLE_REFRESH_MAX_ATTEMPTS = 8;
const TITLE_REFRESH_DELAY_MS = 1500;

function isDefaultConversationTitle(title?: string | null) {
  const normalized = title?.trim();
  return !normalized || DEFAULT_CONVERSATION_TITLES.has(normalized);
}

const AiChat = ({ id: _id }: AiChatProps) => {
  const [chatTitle, setChatTitle] = useState('新对话');
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const chatRef = useRef<HTMLDivElement>(null);
  const titleRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadChatDetailRef = useRef<() => Promise<unknown> | unknown>(() => null);
  const { handlePostingClose, handlePostingOpen, requestStatus, lastError, retryCount } =
    useHaChat();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pendingMessage = searchParams.get('q');
  const pendingModel = searchParams.get('model') ?? undefined;
  const pendingConsumedRef = useRef(false);
  const previousRequestStatusRef = useRef(requestStatus);
  // 首次渲染时 URL 是否带 ?q=（首页发送直达的新会话）：此时会话详情必然还不存在，
  // 直接跳过首次详情拉取，避免一次必现的 404；消息发送完成后 onPersisted 会再拉取。
  const hasPendingMessageOnMountRef = useRef(pendingMessage !== null);
  const hasUpdatedMissionListForNewChatRef = useRef(false);

  const { messages, status, sendMessage, setMessages, stopStream, retryStream } = useAIChatStream({
    chatId: _id,
    onPersisted: () => loadChatDetailRef.current(),
  });

  // 消息展示时间兜底：流式回复等无确定时间来源的消息，记录首次出现在界面时的时间
  const messageIdsKey = JSON.stringify(messages.map((message) => message.id));
  const [messageTimes, setMessageTimes] = useState<Record<string, number>>(() =>
    collectMessageTimes(messages as ChatDisplayMessage[], {})
  );
  const [observedMessageIdsKey, setObservedMessageIdsKey] = useState(messageIdsKey);

  // 渲染期间派生并回填首次观察时间（React 推荐的 adjusting-state-during-render 模式）：
  // 只有消息 ID 集合变化时才记录时间；普通 token 增量不会触发额外渲染。
  if (observedMessageIdsKey !== messageIdsKey) {
    setObservedMessageIdsKey(messageIdsKey);
    setMessageTimes((prev) => collectMessageTimes(messages as ChatDisplayMessage[], prev));
  }

  const loadChatDetail = useCallback(
    async (options?: { preserveOnFailure?: boolean; preserveTitle?: boolean }) => {
      const { preserveOnFailure = false, preserveTitle = false } = options ?? {};

      try {
        const response = await http.get<ResponseData<AiMissionDetail>>(`/chat/${_id}`);

        if (response.code !== 200 || !response.data) {
          startTransition(() => {
            if (!preserveTitle) {
              setChatTitle('新对话');
            }
            if (!preserveOnFailure) {
              setMessages([]);
            }
          });
          return null;
        }

        const nextTitle = response.data.title || '新对话';

        if (
          hasPendingMessageOnMountRef.current &&
          !hasUpdatedMissionListForNewChatRef.current &&
          !isDefaultConversationTitle(nextTitle)
        ) {
          hasUpdatedMissionListForNewChatRef.current = true;
          invalidateChatMissionCache();
        }

        startTransition(() => {
          setChatTitle(nextTitle);
          const snapshotMessages = (response.data.types ?? []) as unknown as UIMessage[];
          setMessages((currentMessages) =>
            mergeChatMessagesForHydration(currentMessages as UIMessage[], snapshotMessages)
          );
        });

        return response.data;
      } catch {
        startTransition(() => {
          if (!preserveTitle) {
            setChatTitle('新对话');
          }
          if (!preserveOnFailure) {
            setMessages([]);
          }
        });
        return null;
      }
    },
    [_id, setMessages]
  );

  // 标题由服务端在流结束后异步生成；详情刷新可能早于持久化完成（首次会 404），
  // 因此在有界时间内重试，同时保留当前消息，避免短暂 404 清空刚完成的回答。
  const refreshTitleUntilReady = useCallback(
    async function refreshTitleUntilReady(attempt = 0) {
      const detail = await loadChatDetail({
        preserveOnFailure: true,
        preserveTitle: true,
      });

      if (
        (detail && !isDefaultConversationTitle(detail.title)) ||
        attempt >= TITLE_REFRESH_MAX_ATTEMPTS
      ) {
        return;
      }

      if (titleRefreshTimerRef.current) {
        clearTimeout(titleRefreshTimerRef.current);
      }

      titleRefreshTimerRef.current = setTimeout(() => {
        void refreshTitleUntilReady(attempt + 1);
      }, TITLE_REFRESH_DELAY_MS);
    },
    [loadChatDetail]
  );

  useEffect(() => {
    loadChatDetailRef.current = refreshTitleUntilReady;
  }, [refreshTitleUntilReady]);

  // useChat 的 onFinish 在部分流式完成场景不会可靠触发；requestStatus 进入
  // success 是已经收敛的终态信号，用它启动标题刷新可覆盖所有正常完成路径。
  useEffect(() => {
    const previousStatus = previousRequestStatusRef.current;
    previousRequestStatusRef.current = requestStatus;

    if (requestStatus === 'success' && previousStatus !== 'success') {
      void loadChatDetailRef.current();
    }
  }, [requestStatus]);

  useEffect(() => {
    return () => {
      if (titleRefreshTimerRef.current) {
        clearTimeout(titleRefreshTimerRef.current);
      }
    };
  }, []);

  // 复制消息内容到剪贴板（兼容不支持 Clipboard API 的环境）
  const handleCopy = useCallback(async (text: string) => {
    const content = text || '';

    try {
      await navigator.clipboard.writeText(content);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = content;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    infoMessage('已复制到剪贴板');
  }, []);

  const scrollSchedulerRef = useRef<ReturnType<typeof createSingleRafScheduler> | null>(null);
  if (scrollSchedulerRef.current === null) {
    scrollSchedulerRef.current = createSingleRafScheduler(() => {
      if (chatRef.current) {
        chatRef.current.scrollTop = chatRef.current.scrollHeight;
      }
    });
  }

  const scheduleScrollToBottom = useCallback(() => {
    scrollSchedulerRef.current?.schedule();
  }, []);

  useEffect(() => {
    const scheduler = scrollSchedulerRef.current;
    return () => scheduler?.cancel();
  }, [_id]);

  // 流式过程自动滚动到底部（2.5.1）
  useEffect(() => {
    if (status === 'streaming') {
      scheduleScrollToBottom();
    }
  }, [messages, scheduleScrollToBottom, status]);

  // 监听status
  useEffect(() => {
    // 再次变为submitted时，说明开始新的请求，新对话滚动到可视窗口最上方
    if (status == 'submitted') {
      emitter.emit('start-streaming', { chatId: _id });
      scheduleScrollToBottom();
    }

    // 再次变为ready时，流式传输结束
    if (status == 'ready') {
      handlePostingClose(); // 关闭发送中按钮
      emitter.emit('quit-streaming', { chatId: _id }); // 发布事件通知posting-box组件停止流式展示
    }
  }, [handlePostingClose, scheduleScrollToBottom, status, _id]);

  useEffect(() => {
    let cancelled = false;

    const initChatDetail = async () => {
      try {
        if (!hasPendingMessageOnMountRef.current) {
          await loadChatDetail();
        }
      } finally {
        if (!cancelled) {
          setIsInitialLoading(false);
        }
      }
    };

    void initChatDetail();

    return () => {
      cancelled = true;
    };
  }, [loadChatDetail]);

  useEffect(() => {
    document.title = chatTitle;
  }, [chatTitle]);

  // 结束流式传输，停止发送中状态（只处理属于当前会话的事件）
  useEffect(() => {
    const handler = (payload: { chatId: string }) => {
      const { chatId } = payload;
      if (chatId !== _id) return;
      void stopStream().finally(() => {
        handlePostingClose();
      });
    };
    emitter.on('stop-send-message', handler);
    return () => {
      emitter.off('stop-send-message', handler);
    };
  }, [handlePostingClose, stopStream, _id]);

  // chat-put组件发布 chat-message 消息时候发送消息（携带 chatId 与模型，只处理当前会话）
  useEffect(() => {
    const handler = (payload: { message: string; chatId: string; model?: string }) => {
      const { message, chatId, model } = payload;
      if (chatId !== _id) return;
      if (checkDuplicate(message, {})) return;
      sendMessage({ text: message, metadata: { sentAt: Date.now() } }, { body: { chatId, model } });
    };
    emitter.on('chat-message', handler);
    return () => {
      emitter.off('chat-message', handler);
    };
  }, [sendMessage, _id]);

  // 从 ai-chat-home 跳转过来后直接发送请求（消息来自 URL searchParams，消费后清理防止刷新重发）
  useEffect(() => {
    if (isInitialLoading) return;
    if (!pendingMessage || pendingConsumedRef.current) return;
    if (checkDuplicate(pendingMessage, {})) return;
    pendingConsumedRef.current = true;
    handlePostingOpen();
    sendMessage(
      { text: pendingMessage, metadata: { sentAt: Date.now() } },
      { body: { chatId: _id, model: pendingModel } }
    );
    router.replace(`/ai-chat/${_id}`);
  }, [_id, handlePostingOpen, isInitialLoading, pendingMessage, pendingModel, router, sendMessage]);

  const isRequestActive =
    requestStatus === 'submitted' || requestStatus === 'retrying' || requestStatus === 'streaming';
  const lastMessage = messages[messages.length - 1];
  const hasEmptyAssistantTail =
    requestStatus === 'error' &&
    lastMessage?.role === 'assistant' &&
    getRenderableBlocks((lastMessage.parts ?? []) as Array<RenderablePart>).length === 0;
  const displayedMessages = hasEmptyAssistantTail ? messages.slice(0, -1) : messages;

  return (
    <div className="ai-chat-container">
      <div className="header">
        <InnerHeader title={chatTitle}></InnerHeader>
      </div>
      <div className="chat-box" ref={chatRef}>
        <div className="container">
          {requestStatus === 'retrying' && lastError && (
            <div className="chat-status-banner">
              <span>
                {lastError}
                {retryCount > 0 ? `（第 ${retryCount} 次）` : ''}
              </span>
            </div>
          )}
          {isInitialLoading ? (
            <div className="chat-initial-loading">
              <HALoading type="simple" />
            </div>
          ) : (
            <>
              {displayedMessages.map((message, index) => (
                <ChatMessageItem
                  key={message.id}
                  message={message as ChatDisplayMessage}
                  chatId={_id}
                  showPostingBox={
                    isRequestActive &&
                    message.role === 'assistant' &&
                    index === displayedMessages.length - 1
                  }
                  time={getMessageTime(
                    message as ChatDisplayMessage,
                    messageTimes[message.id] ?? Date.now()
                  )}
                  onCopy={handleCopy}
                />
              ))}

              {/* 等待 AI 首轮回复 / 回复过程中：独立 loading 气泡（最后一条是用户消息时） */}
              {isRequestActive &&
                messages.length > 0 &&
                messages[messages.length - 1].role === 'user' && (
                  <div className="answer-box chat-pending-box">
                    <PostingBox chatId={_id} />
                  </div>
                )}

              {/* 本轮回答失败：AI 侧展示固定友好文案 + 重试（不直白暴露接口信息） */}
              {requestStatus === 'error' && (
                <div className="answer-box chat-error-box" role="alert">
                  <div className="chat-error-content">
                    <span>AI 回复生成失败，请稍后重试。</span>
                    <button type="button" onClick={() => void retryStream()}>
                      重新生成
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <ChatBottom></ChatBottom>
    </div>
  );
};

export default AiChat;
