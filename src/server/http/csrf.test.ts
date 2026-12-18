import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CSRF_TOKEN_COOKIE_NAME, CSRF_TOKEN_HEADER_NAME } from '@/constants/auth';
import {
  clearCsrfCookie,
  ensureCsrfCookie,
  generateCsrfToken,
  rotateCsrfCookie,
  validateCsrfRequest,
} from './csrf';

const TOKEN = 'a'.repeat(64);
const ORIGIN = 'https://app.example.com';
const URL = `${ORIGIN}/api/repository`;

function makeRequest(
  method: string,
  headers: Record<string, string> = {},
  url = URL
): Request {
  return new Request(url, { method, headers });
}

function validHeaders(overrides: Record<string, string | undefined> = {}) {
  const headers: Record<string, string> = {
    origin: ORIGIN,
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

describe('generateCsrfToken', () => {
  it('returns 64 lowercase hex characters and does not repeat', () => {
    const first = generateCsrfToken();
    const second = generateCsrfToken();

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});

describe('validateCsrfRequest', () => {
  it('allows safe methods without any CSRF headers', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      expect(validateCsrfRequest(makeRequest(method))).toEqual({ ok: true });
    }
  });

  it('accepts a same-origin state-changing request with a matching double-submit token', () => {
    const result = validateCsrfRequest(makeRequest('POST', validHeaders()));

    expect(result).toEqual({ ok: true });
  });

  it('accepts forwarded host and proto headers behind a proxy', () => {
    const result = validateCsrfRequest(
      makeRequest(
        'DELETE',
        validHeaders({
          'x-forwarded-host': 'app.example.com, internal.example',
          'x-forwarded-proto': 'https, http',
        }),
        'http://internal.example/api/docs/1'
      )
    );

    expect(result).toEqual({ ok: true });
  });

  it('rejects a missing Origin header', () => {
    expect(validateCsrfRequest(makeRequest('POST', validHeaders({ origin: undefined })))).toEqual({
      ok: false,
      reason: 'missing_origin',
    });
  });

  it('rejects an opaque or malformed Origin', () => {
    for (const origin of ['null', 'not-a-url', 'file:///tmp/index.html']) {
      expect(validateCsrfRequest(makeRequest('POST', validHeaders({ origin })))).toEqual({
        ok: false,
        reason: 'invalid_origin',
      });
    }
  });

  it('rejects a cross-origin request even with a valid token pair', () => {
    expect(
      validateCsrfRequest(makeRequest('POST', validHeaders({ origin: 'https://evil.example' })))
    ).toEqual({ ok: false, reason: 'origin_mismatch' });
  });

  it('rejects a scheme downgrade against the forwarded protocol', () => {
    expect(
      validateCsrfRequest(
        makeRequest(
          'POST',
          validHeaders({ origin: 'http://app.example.com', 'x-forwarded-proto': 'https' })
        )
      )
    ).toEqual({ ok: false, reason: 'origin_mismatch' });
  });

  it('rejects a missing CSRF cookie', () => {
    expect(validateCsrfRequest(makeRequest('POST', validHeaders({ cookie: undefined })))).toEqual({
      ok: false,
      reason: 'missing_csrf_cookie',
    });
  });

  it('rejects a missing CSRF header', () => {
    expect(
      validateCsrfRequest(makeRequest('POST', validHeaders({ [CSRF_TOKEN_HEADER_NAME]: undefined })))
    ).toEqual({ ok: false, reason: 'missing_csrf_header' });
  });

  it('rejects a mismatched CSRF header value', () => {
    expect(
      validateCsrfRequest(
        makeRequest('POST', validHeaders({ [CSRF_TOKEN_HEADER_NAME]: 'b'.repeat(64) }))
      )
    ).toEqual({ ok: false, reason: 'csrf_mismatch' });
  });

  it('checks PUT and PATCH methods as well', () => {
    for (const method of ['PUT', 'PATCH']) {
      expect(validateCsrfRequest(makeRequest(method, validHeaders()))).toEqual({ ok: true });
      expect(
        validateCsrfRequest(makeRequest(method, validHeaders({ origin: 'https://evil.example' })))
      ).toEqual({ ok: false, reason: 'origin_mismatch' });
    }
  });
});

describe('CSRF cookie helpers', () => {
  let setCookie: ReturnType<typeof vi.fn>;
  let response: { cookies: { set: typeof setCookie } };

  beforeEach(() => {
    setCookie = vi.fn();
    response = { cookies: { set: setCookie } };
  });

  it('issues a readable, lax, 30-day cookie when none exists', () => {
    ensureCsrfCookie(response, makeRequest('GET'));

    expect(setCookie).toHaveBeenCalledTimes(1);
    const options = setCookie.mock.calls[0][0];
    expect(options.name).toBe(CSRF_TOKEN_COOKIE_NAME);
    expect(options.value).toMatch(/^[0-9a-f]{64}$/);
    expect(options.httpOnly).toBe(false);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/');
    expect(options.maxAge).toBe(60 * 60 * 24 * 30);
  });

  it('keeps an existing well-formed CSRF cookie to avoid breaking concurrent requests', () => {
    ensureCsrfCookie(
      response,
      makeRequest('GET', { cookie: `${CSRF_TOKEN_COOKIE_NAME}=${TOKEN}` })
    );

    expect(setCookie).not.toHaveBeenCalled();
  });

  it('rotates a malformed CSRF cookie instead of trusting it', () => {
    ensureCsrfCookie(response, makeRequest('GET', { cookie: `${CSRF_TOKEN_COOKIE_NAME}=weak` }));

    expect(setCookie).toHaveBeenCalledTimes(1);
    expect(setCookie.mock.calls[0][0].value).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rotates the cookie with a fresh token after login', () => {
    rotateCsrfCookie(response);

    expect(setCookie).toHaveBeenCalledTimes(1);
    expect(setCookie.mock.calls[0][0].name).toBe(CSRF_TOKEN_COOKIE_NAME);
    expect(setCookie.mock.calls[0][0].value).toMatch(/^[0-9a-f]{64}$/);
    expect(setCookie.mock.calls[0][0].httpOnly).toBe(false);
  });

  it('clears the cookie on logout with maxAge 0', () => {
    clearCsrfCookie(response);

    expect(setCookie).toHaveBeenCalledTimes(1);
    expect(setCookie.mock.calls[0][0]).toMatchObject({
      name: CSRF_TOKEN_COOKIE_NAME,
      value: '',
      maxAge: 0,
    });
  });
});
