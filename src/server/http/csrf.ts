import {
  CSRF_TOKEN_COOKIE_MAX_AGE_SECONDS,
  CSRF_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_HEADER_NAME,
  SAFE_HTTP_METHODS,
} from '@/constants/auth';

type SafeHttpMethod = (typeof SAFE_HTTP_METHODS)[number];

export type CsrfFailureReason =
  | 'missing_origin'
  | 'invalid_origin'
  | 'origin_mismatch'
  | 'missing_csrf_cookie'
  | 'missing_csrf_header'
  | 'csrf_mismatch';

export type CsrfValidationResult = { ok: true } | { ok: false; reason: CsrfFailureReason };

interface CsrfCookieOptions {
  name: string;
  value: string;
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  path: string;
  maxAge: number;
}

interface CsrfCookieResponse {
  cookies: {
    set: (options: CsrfCookieOptions) => void;
  };
}

const CSRF_TOKEN_BYTE_LENGTH = 32;
const CSRF_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function generateCsrfToken(): string {
  const bytes = new Uint8Array(CSRF_TOKEN_BYTE_LENGTH);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isSafeHttpMethod(method: string): boolean {
  return SAFE_HTTP_METHODS.includes(method.toUpperCase() as SafeHttpMethod);
}

export function readCookieValue(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) {
    return undefined;
  }

  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      return rest.join('=') || undefined;
    }
  }

  return undefined;
}

function firstForwardedValue(value: string | null): string | undefined {
  return value?.split(',')[0]?.trim() || undefined;
}

function normalizeProtocol(value: string): string {
  const lower = value.toLowerCase();
  return lower.endsWith(':') ? lower : `${lower}:`;
}

function getRequestProtocol(url: string): string | undefined {
  try {
    return new URL(url).protocol;
  } catch {
    return undefined;
  }
}

function getRequestHost(url: string): string | undefined {
  try {
    return new URL(url).host || undefined;
  } catch {
    return undefined;
  }
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) {
    return false;
  }

  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }

  return diff === 0;
}

/**
 * 校验 Cookie 认证写请求的同源与 CSRF 双提交令牌：
 * 1) Origin 必须是 http/https，并与 Host（优先 x-forwarded-host）一致；
 * 2) 有 x-forwarded-proto 或可解析请求 URL 时，协议也必须一致；
 * 3) 请求头 x-csrf-token 必须与 Cookie ha_note_csrf_token 完全一致。
 */
export function validateCsrfRequest(
  request: Pick<Request, 'method' | 'url' | 'headers'>
): CsrfValidationResult {
  if (isSafeHttpMethod(request.method)) {
    return { ok: true };
  }

  const origin = request.headers.get('origin');
  if (!origin) {
    return { ok: false, reason: 'missing_origin' };
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return { ok: false, reason: 'invalid_origin' };
  }

  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
    return { ok: false, reason: 'invalid_origin' };
  }

  const expectedHost =
    firstForwardedValue(request.headers.get('x-forwarded-host')) ??
    firstForwardedValue(request.headers.get('host')) ??
    getRequestHost(request.url);

  if (!expectedHost || originUrl.host.toLowerCase() !== expectedHost.toLowerCase()) {
    return { ok: false, reason: 'origin_mismatch' };
  }

  const forwardedProto = firstForwardedValue(request.headers.get('x-forwarded-proto'));
  const expectedProtocol = forwardedProto
    ? normalizeProtocol(forwardedProto)
    : getRequestProtocol(request.url);

  if (expectedProtocol && originUrl.protocol !== expectedProtocol) {
    return { ok: false, reason: 'origin_mismatch' };
  }

  const cookieToken = readCookieValue(request.headers.get('cookie'), CSRF_TOKEN_COOKIE_NAME);
  if (!cookieToken) {
    return { ok: false, reason: 'missing_csrf_cookie' };
  }

  const headerToken = request.headers.get(CSRF_TOKEN_HEADER_NAME);
  if (!headerToken) {
    return { ok: false, reason: 'missing_csrf_header' };
  }

  if (!constantTimeEqual(headerToken, cookieToken)) {
    return { ok: false, reason: 'csrf_mismatch' };
  }

  return { ok: true };
}

export function getCsrfCookieOptions() {
  return {
    httpOnly: false,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: CSRF_TOKEN_COOKIE_MAX_AGE_SECONDS,
  };
}

export function rotateCsrfCookie(response: CsrfCookieResponse): void {
  response.cookies.set({
    name: CSRF_TOKEN_COOKIE_NAME,
    value: generateCsrfToken(),
    ...getCsrfCookieOptions(),
  });
}

export function clearCsrfCookie(response: CsrfCookieResponse): void {
  response.cookies.set({
    name: CSRF_TOKEN_COOKIE_NAME,
    value: '',
    ...getCsrfCookieOptions(),
    maxAge: 0,
  });
}

/** 为后续写请求准备可读的 CSRF Cookie；已有合法值时保持不变，避免并发请求失配。 */
export function ensureCsrfCookie(
  response: CsrfCookieResponse,
  request: Pick<Request, 'headers'>
): void {
  const existing = readCookieValue(request.headers.get('cookie'), CSRF_TOKEN_COOKIE_NAME);
  if (existing && CSRF_TOKEN_PATTERN.test(existing)) {
    return;
  }

  rotateCsrfCookie(response);
}
