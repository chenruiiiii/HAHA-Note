import {
  CSRF_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_HEADER_NAME,
  SAFE_HTTP_METHODS,
} from '@/constants/auth';

type SafeHttpMethod = (typeof SAFE_HTTP_METHODS)[number];

export function isSafeHttpMethod(method?: string): boolean {
  const normalized = (method ?? 'GET').toUpperCase() as SafeHttpMethod;
  return SAFE_HTTP_METHODS.includes(normalized);
}

/**
 * 读取前端可读的 CSRF 双提交 Cookie。
 * 传入 cookieString 便于单测；浏览器环境默认读取 document.cookie。
 */
export function readCsrfTokenFromCookie(
  cookieString: string = typeof document === 'undefined' ? '' : document.cookie
): string | undefined {
  if (!cookieString) {
    return undefined;
  }

  for (const part of cookieString.split(';')) {
    const [name, ...rest] = part.trim().split('=');

    if (name === CSRF_TOKEN_COOKIE_NAME) {
      const rawValue = rest.join('=');
      try {
        return decodeURIComponent(rawValue) || undefined;
      } catch {
        return rawValue || undefined;
      }
    }
  }

  return undefined;
}

/** 非安全方法返回应附加的 CSRF 请求头；读不到 Cookie 时返回空对象，由服务端统一拒绝。 */
export function getCsrfHeaderRecord(method?: string): Record<string, string> {
  if (isSafeHttpMethod(method)) {
    return {};
  }

  const token = readCsrfTokenFromCookie();
  return token ? { [CSRF_TOKEN_HEADER_NAME]: token } : {};
}

/** 给原生 fetch 的 init 附加 CSRF 请求头（仅 POST/PUT/PATCH/DELETE 等非安全方法）。 */
export function withCsrfFetchInit(init: RequestInit): RequestInit {
  if (isSafeHttpMethod(init.method)) {
    return init;
  }

  const token = readCsrfTokenFromCookie();
  if (!token) {
    return init;
  }

  const headers = new Headers(init.headers);
  headers.set(CSRF_TOKEN_HEADER_NAME, token);
  return { ...init, headers };
}

export interface CsrfPreparedRequest {
  input: RequestInfo | URL;
  init?: RequestInit;
}

/**
 * 同时兼容 fetch(url, init) 与 fetch(Request) 两种调用方式：
 * 保留 Request 对象自带的 method/headers，再注入 CSRF header。
 */
export function withCsrfForRequest(
  input: RequestInfo | URL,
  init?: RequestInit
): CsrfPreparedRequest {
  const isRequestInput = typeof Request !== 'undefined' && input instanceof Request;
  const method = init?.method ?? (isRequestInput ? (input as Request).method : 'GET');

  if (isSafeHttpMethod(method)) {
    return { input, init };
  }

  const token = readCsrfTokenFromCookie();
  if (!token) {
    return { input, init };
  }

  const headers = isRequestInput ? new Headers((input as Request).headers) : new Headers();
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  headers.set(CSRF_TOKEN_HEADER_NAME, token);

  if (isRequestInput && !init) {
    return { input: new Request(input as Request, { headers }) };
  }

  return { input, init: { ...init, headers } };
}
