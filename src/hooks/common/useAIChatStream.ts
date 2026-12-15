'use client';

import { useAppDispatch } from '@/store';
import {
  resetChatRequestStateAction,
  setChatErrorAction,
  setChatRequestStateAction,
} from '@/store/modules/chat';
import { infoMessage, warningMessage } from '@/utils/message_reminder';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useCallback, useEffect, useRef } from 'react';
import { getBudget, rateMetric, trackPerformance } from '@/lib/performance';
import { redirectToLogin, refreshAuthSession } from '@/lib/http';
import {
  resolveErrorTransition,
  resolveReadyTransition,
  type TerminalStreamStatus,
} from '@/lib/ai/chat-stream-state';

interface UseAIChatStreamProps {
  chatId: string;
  onPersisted?: () => Promise<unknown> | unknown;
}

const MAX_AUTO_RETRY = 2;
const RETRY_DELAY_MS = 1200;
const CHAT_UI_THROTTLE_MS = 50;

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/** 埋点收敛：请求开始（Q15） */
function reportStarted(retryCount: number) {
  trackPerformance('ai_generation_started', {
    route: '/ai-chat/[id]',
    retry_count: retryCount,
  });
}

/** 埋点收敛：首 token（Q15） */
function reportFirstToken(firstTokenMs: number, retryCount: number) {
  trackPerformance('ai_first_token', {
    route: '/ai-chat/[id]',
    metric_name: 'ai_first_token_ms',
    first_token_ms: firstTokenMs,
    value: firstTokenMs,
    rating: rateMetric(firstTokenMs, getBudget('ai_first_token_ms')),
    success: true,
    retry_count: retryCount,
  });
}

/** 埋点收敛：完成 / 失败（Q15） */
function reportFinished(opts: {
  totalMs?: number;
  success: boolean;
  errorType?: string;
  retryCount: number;
}) {
  trackPerformance(opts.success ? 'ai_generation_completed' : 'ai_generation_failed', {
    route: '/ai-chat/[id]',
    metric_name: 'ai_total_ms',
    total_ms: opts.totalMs,
    value: opts.totalMs,
    rating:
      typeof opts.totalMs === 'number'
        ? rateMetric(opts.totalMs, getBudget('ai_total_ms'))
        : undefined,
    success: opts.success,
    error_type: opts.errorType,
    retry_count: opts.retryCount,
  });
}

/** 埋点收敛：用户停止（Q15） */
function reportCancelled(opts: { totalMs?: number; retryCount: number }) {
  trackPerformance('ai_generation_cancelled', {
    route: '/ai-chat/[id]',
    metric_name: 'ai_total_ms',
    total_ms: opts.totalMs,
    value: opts.totalMs,
    success: false,
    retry_count: opts.retryCount,
  });
}

/**
 * 错误文案分类（Q9 / 2.3）。
 *
 * 优先按 AI SDK 错误对象自带的 `statusCode` 分类（后端双通道透传）；
 * 其次尝试解析后端以 JSON 文本形式透传的错误（如 `{ code, message }`），
 * 提取其中的 `message` 作为用户可读文案，避免把整段接口信息直白暴露；
 * 其余情况回退到 error.message；都不满足时给出保守文案。
 * 用户手动停止产生的 AbortError 返回空字符串，由调用方决定不展示。
 */
function getFriendlyError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return '';
  }

  const statusCode = (error as { statusCode?: number })?.statusCode;

  if (statusCode === 401) {
    return '登录状态已失效，请重新登录';
  }
  if (statusCode === 429) {
    return '请求过于频繁，请稍后重试';
  }
  if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
    return '请求参数有误，请检查后重试';
  }

  const message = (error as { message?: string })?.message;

  if (typeof message === 'string' && message) {
    // DefaultChatTransport 在非 2xx 时会把响应文本整体塞进 Error.message，
    // 后端约定 JSON 错误为 { code, message }：解析出 message 字段再展示。
    try {
      const parsed = JSON.parse(message) as { code?: unknown; message?: unknown };

      if (typeof parsed?.message === 'string' && parsed.message) {
        return parsed.message;
      }
    } catch {
      // 不是 JSON：继续按普通错误文案处理
    }

    // 网络层原生错误（fetch failed 等）不要直白展示英文原文，
    // 统一回落为保守的可读文案。
    if (/fetch|network/i.test(message)) {
      return '网络连接中断，请检查网络后重试';
    }

    if (/^an error occurred\.?$/i.test(message.trim())) {
      return '对话服务异常，请稍后重试';
    }

    return message;
  }

  return '网络连接中断，请检查网络后重试';
}

// 聊天流走原生 fetch，不经 axios 拦截器：这里在 transport 层补齐 401 处理。
// 401 时先静默刷新（与 axios 通道共享同一刷新请求），成功则自动重试一次；
// 刷新失败说明登录态彻底失效，跳转登录页。
let lastAuthRefreshAt = 0;

const transportFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);

  if (response.status !== 401) {
    return response;
  }

  const now = Date.now();

  // 已刚刷新过又 401（重试仍失败）：登录态彻底失效，跳转登录
  if (now - lastAuthRefreshAt < 60_000) {
    redirectToLogin();
    throw new Error('登录状态已失效，请重新登录');
  }

  lastAuthRefreshAt = now;

  try {
    await refreshAuthSession();
  } catch {
    redirectToLogin();
    throw new Error('登录状态已失效，请重新登录');
  }

  return fetch(input, init);
};

export function useAIChatStream({ chatId, onPersisted }: UseAIChatStreamProps) {
  const dispatch = useAppDispatch();
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const hasPendingRetryRef = useRef(false);
  const requestStartedAtRef = useRef<number | null>(null);
  const hasReportedFirstTokenRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastModelRef = useRef<string | undefined>(undefined);
  const activeRequestRef = useRef(false);
  const terminalStatusRef = useRef<TerminalStreamStatus>(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const { messages, status, error, sendMessage, setMessages, regenerate, stop, clearError } =
    useChat({
      id: chatId,
      experimental_throttle: CHAT_UI_THROTTLE_MS,
      transport: new DefaultChatTransport({
        api: '/api/chat-detail',
        fetch: transportFetch,
        body: {
          chatId,
        },
      }),
      onError: (chatError) => {
        if (!isMountedRef.current) return;
        // 用户手动停止产生的 AbortError：不展示错误提示，不计入重试
        if (chatError.name === 'AbortError') return;

        terminalStatusRef.current = 'error';
        dispatch(setChatErrorAction({ chatId, error: getFriendlyError(chatError) }));
      },
      onFinish: async ({ isAbort, isDisconnect, isError }) => {
        if (!isMountedRef.current) return;

        const totalMs = requestStartedAtRef.current
          ? Math.round(now() - requestStartedAtRef.current)
          : undefined;

        try {
          if (isAbort) {
            reportCancelled({ totalMs, retryCount: retryCountRef.current });

            terminalStatusRef.current = 'aborted';
            activeRequestRef.current = false;
            dispatch(
              setChatRequestStateAction({
                chatId,
                requestStatus: 'aborted',
                isPosting: false,
              })
            );
            retryCountRef.current = 0;
            hasPendingRetryRef.current = false;
            clearRetryTimer();
            await onPersisted?.();
            return;
          }

          // 仅网络断开执行有限自动重试；业务错误（isError）不自动重试
          if (isDisconnect && retryCountRef.current < MAX_AUTO_RETRY) {
            hasPendingRetryRef.current = true;
            terminalStatusRef.current = null;
            const nextRetryCount = retryCountRef.current + 1;

            dispatch(
              setChatRequestStateAction({
                chatId,
                requestStatus: 'retrying',
                isPosting: true,
                retryCount: nextRetryCount,
                lastError: '流式连接中断，正在重试',
              })
            );

            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              if (!isMountedRef.current) return;

              retryCountRef.current = nextRetryCount;
              requestStartedAtRef.current = now();
              hasReportedFirstTokenRef.current = false;
              reportStarted(nextRetryCount);
              clearError();
              void regenerate({
                body: {
                  chatId,
                  model: lastModelRef.current,
                },
              });
            }, RETRY_DELAY_MS);

            return;
          }

          // 正常结束 / 错误且不自动重试：进入终结态。onError 已记录的失败
          // 优先级更高，不能被随后到达的 finish 回调覆盖为成功。
          const completedRetryCount = retryCountRef.current;
          const failed = isDisconnect || isError || terminalStatusRef.current === 'error';
          terminalStatusRef.current = failed ? 'error' : 'success';
          activeRequestRef.current = false;
          retryCountRef.current = 0;
          hasPendingRetryRef.current = false;
          clearRetryTimer();

          reportFinished({
            totalMs,
            success: !failed,
            errorType: isDisconnect ? 'disconnect' : isError ? 'ai_error' : undefined,
            retryCount: completedRetryCount,
          });

          dispatch(
            setChatRequestStateAction({
              chatId,
              requestStatus: failed ? 'error' : 'success',
              isPosting: false,
              // 失败时不覆盖 onError 已写入的友好文案（如"对话服务异常，请稍后重试"），
              // 由页面 banner 展示具体原因；成功时清空历史错误。
              lastError: failed ? undefined : '',
            })
          );
          await onPersisted?.();
        } catch (err) {
          console.error('消息持久化异常', err);
        }
      },
    });

  // 默认由业务回调写入终结态；error effect 作为兜底，避免 SDK 进入 error
  // 但 onError/onFinish 因渲染生命周期竞态未写入 Redux 时一直停在思考中。
  useEffect(() => {
    if (status === 'submitted') {
      activeRequestRef.current = true;
      terminalStatusRef.current = null;
      dispatch(
        setChatRequestStateAction({
          chatId,
          requestStatus: hasPendingRetryRef.current ? 'retrying' : 'submitted',
          isPosting: true,
          lastError: hasPendingRetryRef.current ? '正在重新连接流式响应' : '',
        })
      );
      return;
    }

    if (status === 'streaming') {
      activeRequestRef.current = true;

      if (requestStartedAtRef.current && !hasReportedFirstTokenRef.current) {
        const firstTokenMs = Math.round(now() - requestStartedAtRef.current);
        hasReportedFirstTokenRef.current = true;

        reportFirstToken(firstTokenMs, retryCountRef.current);
      }

      hasPendingRetryRef.current = false;
      dispatch(
        setChatRequestStateAction({
          chatId,
          requestStatus: 'streaming',
          isPosting: true,
          retryCount: retryCountRef.current,
          lastError: '',
        })
      );
      return;
    }

    if (status === 'error') {
      // 网络断开且仍有自动重试机会时，由 onFinish 接管并切换到 retrying。
      if (resolveErrorTransition({ retryPending: hasPendingRetryRef.current }) === 'defer-retry') {
        return;
      }

      terminalStatusRef.current = 'error';
      activeRequestRef.current = false;
      retryCountRef.current = 0;
      clearRetryTimer();
      dispatch(
        setChatRequestStateAction({
          chatId,
          requestStatus: 'error',
          isPosting: false,
          retryCount: 0,
          lastError: error ? getFriendlyError(error) : '对话服务异常，请稍后重试',
        })
      );
      return;
    }

    // AI SDK 的 ready 是流结束信号：立即收起回复中样式，但错误/中止终态优先，
    // 不能被后到的 ready 覆盖。
    if (status === 'ready') {
      const transition = resolveReadyTransition({
        activeRequest: activeRequestRef.current,
        retryPending: hasPendingRetryRef.current,
        terminalStatus: terminalStatusRef.current,
      });

      if (transition === 'ignore') {
        return;
      }

      activeRequestRef.current = false;

      if (transition === 'complete') {
        terminalStatusRef.current = 'success';
        dispatch(
          setChatRequestStateAction({
            chatId,
            requestStatus: 'success',
            isPosting: false,
            lastError: '',
          })
        );
      }
    }
  }, [chatId, clearRetryTimer, dispatch, error, status]);

  // 保持最新 stop 引用，供卸载清理使用（避免依赖过期的闭包）
  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  // 组件卸载兜底（2.2）：中止进行中的流式请求、清除定时器、只清理当前会话状态
  useEffect(() => {
    // React Strict Mode 会执行一次 effect setup -> cleanup -> setup。
    // 必须在 setup 时恢复挂载标记，否则后续 onError/onFinish 会被永久拦截。
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      clearRetryTimer();
      dispatch(resetChatRequestStateAction({ chatId }));
      void stopRef.current();
    };
  }, [chatId, clearRetryTimer, dispatch]);

  const stopStream = useCallback(async () => {
    const totalMs = requestStartedAtRef.current
      ? Math.round(now() - requestStartedAtRef.current)
      : undefined;

    reportCancelled({ totalMs, retryCount: retryCountRef.current });

    clearRetryTimer();
    hasPendingRetryRef.current = false;
    retryCountRef.current = 0;
    await stop();
    warningMessage('已停止本次生成');
  }, [clearRetryTimer, stop]);

  const retryStream = useCallback(async () => {
    clearRetryTimer();
    retryCountRef.current = 0;
    hasPendingRetryRef.current = false;
    clearError();
    requestStartedAtRef.current = now();
    hasReportedFirstTokenRef.current = false;
    activeRequestRef.current = true;
    terminalStatusRef.current = null;

    reportStarted(0);

    dispatch(
      setChatRequestStateAction({
        chatId,
        requestStatus: 'retrying',
        isPosting: true,
        lastError: '',
      })
    );

    await regenerate({
      body: {
        chatId,
        model: lastModelRef.current,
      },
    });
    infoMessage('已重新发起本轮回答');
  }, [chatId, clearError, clearRetryTimer, dispatch, regenerate]);

  const trackedSendMessage = useCallback(
    (message?: Parameters<typeof sendMessage>[0], options?: Parameters<typeof sendMessage>[1]) => {
      requestStartedAtRef.current = now();
      hasReportedFirstTokenRef.current = false;
      activeRequestRef.current = true;
      terminalStatusRef.current = null;
      retryCountRef.current = 0;

      // 记录本次请求的模型，断线重试/手动重试时保持同一模型
      const body = options?.body as { model?: string } | undefined;
      if (body?.model) {
        lastModelRef.current = body.model;
      }

      reportStarted(0);

      return sendMessage(message, options);
    },
    [sendMessage]
  );

  return {
    messages,
    status,
    error,
    sendMessage: trackedSendMessage,
    setMessages,
    stopStream,
    retryStream,
  };
}
