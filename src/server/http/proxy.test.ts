import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_HEADER_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
} from '@/constants/auth';
import { createAccessToken, verifyAccessToken } from '@/lib/auth-token';

const findAuthSessionByRefreshTokenMock = vi.hoisted(() => vi.fn());
const validateAccessSessionMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth/session-service', () => ({
  findAuthSessionByRefreshToken: findAuthSessionByRefreshTokenMock,
  validateAccessSession: validateAccessSessionMock,
}));

import { proxy } from '../../../proxy';

const APP_ORIGIN = 'http://localhost:3000';
const TOKEN = 'c'.repeat(64);
const ORIGINAL_DATA_BACKEND = process.env.DATA_BACKEND;
const sessionUser = {
  userId: 'user-1',
  username: 'tester',
  nickname: 'Tester',
  role: 'USER',
};

function makeRequest(
  path: string,
  init?: { method?: string; headers?: Record<string, string> }
): NextRequest {
  return new NextRequest(`${APP_ORIGIN}${path}`, init);
}

function csrfHeaders(overrides: Record<string, string | undefined> = {}) {
  const headers: Record<string, string> = {
    origin: APP_ORIGIN,
    cookie: `${CSRF_TOKEN_COOKIE_NAME}=${TOKEN}`,
    [CSRF_TOKEN_HEADER_NAME]: TOKEN,
  };

  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete headers[key];
    } else {
      headers[key] = value;
    }
  }

  return headers;
}

function cookieHeader(cookies: Record<string, string>) {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

beforeEach(() => {
  delete process.env.DATA_BACKEND;
  findAuthSessionByRefreshTokenMock.mockReset();
  validateAccessSessionMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  if (ORIGINAL_DATA_BACKEND === undefined) {
    delete process.env.DATA_BACKEND;
  } else {
    process.env.DATA_BACKEND = ORIGINAL_DATA_BACKEND;
  }
});

describe('proxy CSRF enforcement', () => {
  it('rejects a cross-origin state-changing request with 403 before route logic', async () => {
    const response = await proxy(
      makeRequest('/api/login', {
        method: 'POST',
        headers: csrfHeaders({ origin: 'https://evil.example' }),
      })
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toMatchObject({ code: 403, data: null });
  });

  it('rejects a same-origin state-changing request missing the CSRF header', async () => {
    const response = await proxy(
      makeRequest('/api/login', {
        method: 'POST',
        headers: csrfHeaders({ [CSRF_TOKEN_HEADER_NAME]: undefined }),
      })
    );

    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe(403);
  });

  it('rejects a state-changing request missing Origin', async () => {
    const response = await proxy(
      makeRequest('/api/login', {
        method: 'POST',
        headers: csrfHeaders({ origin: undefined }),
      })
    );

    expect(response.status).toBe(403);
  });

  it('passes a trusted same-origin request forward and keeps the existing CSRF cookie', async () => {
    const response = await proxy(
      makeRequest('/api/login', {
        method: 'POST',
        headers: csrfHeaders(),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.cookies.get(CSRF_TOKEN_COOKIE_NAME)).toBeUndefined();
  });

  it('issues a readable CSRF cookie on safe page requests when missing', async () => {
    const response = await proxy(makeRequest('/login'));

    const cookie = response.cookies.get(CSRF_TOKEN_COOKIE_NAME);
    expect(cookie?.value).toMatch(/^[0-9a-f]{64}$/);
    expect(response.headers.get('set-cookie')).toContain('Path=/');
    expect(response.headers.get('set-cookie')).not.toContain('HttpOnly');
  });

  it('does not reissue the CSRF cookie when a valid one is already present', async () => {
    const response = await proxy(
      makeRequest('/login', {
        headers: { cookie: `${CSRF_TOKEN_COOKIE_NAME}=${TOKEN}` },
      })
    );

    expect(response.cookies.get(CSRF_TOKEN_COOKIE_NAME)).toBeUndefined();
  });

  it('keeps the existing auth flow after CSRF passes', async () => {
    const response = await proxy(
      makeRequest('/api/repository', {
        method: 'POST',
        headers: csrfHeaders(),
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/login');
  });
});

describe('proxy session-bound authentication', () => {
  it('validates the bound session before allowing a request in Prisma mode', async () => {
    process.env.DATA_BACKEND = 'prisma';
    const accessToken = await createAccessToken({
      ...sessionUser,
      sessionId: 'session-1',
    });
    validateAccessSessionMock.mockResolvedValue(sessionUser);

    const response = await proxy(
      makeRequest('/api/repository', {
        headers: { cookie: `${ACCESS_TOKEN_COOKIE_NAME}=${accessToken}` },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(validateAccessSessionMock).toHaveBeenCalledWith('user-1', 'session-1');
    expect(findAuthSessionByRefreshTokenMock).not.toHaveBeenCalled();
  });

  it('redirects and clears auth cookies when the bound session is no longer active', async () => {
    process.env.DATA_BACKEND = 'prisma';
    const accessToken = await createAccessToken({
      ...sessionUser,
      sessionId: 'session-1',
    });
    validateAccessSessionMock.mockResolvedValue(null);
    findAuthSessionByRefreshTokenMock.mockResolvedValue(null);

    const response = await proxy(
      makeRequest('/api/repository', {
        headers: {
          cookie: cookieHeader({
            [ACCESS_TOKEN_COOKIE_NAME]: accessToken,
            [REFRESH_TOKEN_COOKIE_NAME]: 'refresh-token',
          }),
        },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/login');
    expect(findAuthSessionByRefreshTokenMock).toHaveBeenCalledWith('refresh-token');
    expect(response.cookies.get(ACCESS_TOKEN_COOKIE_NAME)?.value).toBe('');
    expect(response.cookies.get(REFRESH_TOKEN_COOKIE_NAME)?.value).toBe('');
  });

  it('reissues an access token for an active refresh session and forwards it downstream', async () => {
    process.env.DATA_BACKEND = 'prisma';
    const staleAccessToken = await createAccessToken({
      ...sessionUser,
      sessionId: 'session-revoked',
    });
    const refreshToken = 'refresh-token-for-active-session';
    validateAccessSessionMock.mockResolvedValue(null);
    findAuthSessionByRefreshTokenMock.mockResolvedValue({
      sessionId: 'session-2',
      user: { ...sessionUser, userId: 'user-2' },
    });

    const response = await proxy(
      makeRequest('/api/repository', {
        headers: {
          cookie: cookieHeader({
            [ACCESS_TOKEN_COOKIE_NAME]: staleAccessToken,
            [REFRESH_TOKEN_COOKIE_NAME]: refreshToken,
          }),
        },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(findAuthSessionByRefreshTokenMock).toHaveBeenCalledWith(refreshToken);

    const refreshedAccessToken = response.cookies.get(ACCESS_TOKEN_COOKIE_NAME)?.value;
    expect(refreshedAccessToken).toBeTruthy();
    expect(refreshedAccessToken).not.toBe(staleAccessToken);

    const verified = await verifyAccessToken(refreshedAccessToken);
    expect(verified.valid).toBe(true);
    expect(verified.payload).toMatchObject({
      userId: 'user-2',
      sessionId: 'session-2',
      type: 'access',
    });

    const forwardedCookie = response.headers.get('x-middleware-request-cookie') ?? '';
    expect(forwardedCookie).toContain(`${ACCESS_TOKEN_COOKIE_NAME}=${refreshedAccessToken}`);
    expect(forwardedCookie).toContain(`${REFRESH_TOKEN_COOKIE_NAME}=${refreshToken}`);
    expect(response.cookies.get(REFRESH_TOKEN_COOKIE_NAME)).toBeUndefined();
  });

  it('does not allow access when session validation fails unexpectedly', async () => {
    process.env.DATA_BACKEND = 'prisma';
    const accessToken = await createAccessToken({
      ...sessionUser,
      sessionId: 'session-1',
    });
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    validateAccessSessionMock.mockRejectedValue(new Error('database unavailable'));
    findAuthSessionByRefreshTokenMock.mockResolvedValue(null);

    const response = await proxy(
      makeRequest('/api/repository', {
        headers: { cookie: `${ACCESS_TOKEN_COOKIE_NAME}=${accessToken}` },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/login');
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[auth proxy] failed to validate access session',
      expect.any(Error)
    );
  });

  it('keeps stateless JWT validation outside Prisma mode', async () => {
    const accessToken = await createAccessToken({
      ...sessionUser,
      sessionId: 'session-1',
    });

    const response = await proxy(
      makeRequest('/api/repository', {
        headers: { cookie: `${ACCESS_TOKEN_COOKIE_NAME}=${accessToken}` },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(validateAccessSessionMock).not.toHaveBeenCalled();
  });
});
