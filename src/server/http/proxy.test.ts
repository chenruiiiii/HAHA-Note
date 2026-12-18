import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { CSRF_TOKEN_COOKIE_NAME, CSRF_TOKEN_HEADER_NAME } from '@/constants/auth';

const findAuthSessionByRefreshTokenMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth/session-service', () => ({
  findAuthSessionByRefreshToken: findAuthSessionByRefreshTokenMock,
}));

import { proxy } from '../../../proxy';

const APP_ORIGIN = 'http://localhost:3000';
const TOKEN = 'c'.repeat(64);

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

beforeEach(() => {
  findAuthSessionByRefreshTokenMock.mockReset();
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
