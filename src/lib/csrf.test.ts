import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSRF_TOKEN_COOKIE_NAME, CSRF_TOKEN_HEADER_NAME } from '@/constants/auth';
import {
  getCsrfHeaderRecord,
  isSafeHttpMethod,
  readCsrfTokenFromCookie,
  withCsrfFetchInit,
  withCsrfForRequest,
} from './csrf';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubDocumentCookie(cookie: string) {
  vi.stubGlobal('document', { cookie });
}

describe('isSafeHttpMethod', () => {
  it('treats GET, HEAD, OPTIONS and undefined as safe', () => {
    expect(isSafeHttpMethod()).toBe(true);
    expect(isSafeHttpMethod('GET')).toBe(true);
    expect(isSafeHttpMethod('head')).toBe(true);
    expect(isSafeHttpMethod('OPTIONS')).toBe(true);
  });

  it('treats state-changing methods as unsafe', () => {
    for (const method of ['POST', 'put', 'PATCH', 'delete']) {
      expect(isSafeHttpMethod(method)).toBe(false);
    }
  });
});

describe('readCsrfTokenFromCookie', () => {
  it('extracts the CSRF cookie from a cookie string', () => {
    const cookie = `theme=light; ${CSRF_TOKEN_COOKIE_NAME}=abc123; other=1`;

    expect(readCsrfTokenFromCookie(cookie)).toBe('abc123');
  });

  it('falls back to document.cookie when no argument is provided', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=from-document`);

    expect(readCsrfTokenFromCookie()).toBe('from-document');
  });

  it('returns undefined when the cookie is missing or empty', () => {
    expect(readCsrfTokenFromCookie('theme=light')).toBeUndefined();
    expect(readCsrfTokenFromCookie(`${CSRF_TOKEN_COOKIE_NAME}=`)).toBeUndefined();
  });

  it('returns the raw value instead of throwing on malformed percent-encoding', () => {
    expect(readCsrfTokenFromCookie(`${CSRF_TOKEN_COOKIE_NAME}=bad%value`)).toBe('bad%value');
  });
});

describe('getCsrfHeaderRecord', () => {
  it('returns the CSRF header for unsafe methods', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-123`);

    expect(getCsrfHeaderRecord('post')).toEqual({ [CSRF_TOKEN_HEADER_NAME]: 'token-123' });
  });

  it('returns an empty object for safe methods', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-123`);

    expect(getCsrfHeaderRecord('GET')).toEqual({});
    expect(getCsrfHeaderRecord(undefined)).toEqual({});
  });

  it('returns an empty object when the cookie is unavailable', () => {
    expect(getCsrfHeaderRecord('POST')).toEqual({});
  });
});

describe('withCsrfFetchInit', () => {
  it('adds the CSRF header to state-changing requests and keeps existing headers', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-456`);

    const init = withCsrfFetchInit({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const headers = new Headers(init.headers);

    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get(CSRF_TOKEN_HEADER_NAME)).toBe('token-456');
  });

  it('leaves safe requests untouched', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-456`);
    const init = { method: 'GET' };

    expect(withCsrfFetchInit(init)).toEqual(init);
  });

  it('leaves the request untouched when no CSRF cookie exists', () => {
    const init = { method: 'POST' };

    expect(withCsrfFetchInit(init)).toEqual(init);
  });
});

describe('withCsrfForRequest', () => {
  it('adds the CSRF header to a string URL request', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-789`);

    const prepared = withCsrfForRequest('/api/repository', {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });

    expect(prepared.input).toBe('/api/repository');
    const headers = new Headers(prepared.init?.headers);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get(CSRF_TOKEN_HEADER_NAME)).toBe('token-789');
  });

  it('preserves a Request object method, body, and existing headers', async () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-abc`);
    const original = new Request('http://localhost/api/repository', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"ok":true}',
    });

    const prepared = withCsrfForRequest(original);

    expect(prepared.input).toBeInstanceOf(Request);
    expect(prepared.init).toBeUndefined();
    expect((prepared.input as Request).method).toBe('POST');
    expect((prepared.input as Request).headers.get(CSRF_TOKEN_HEADER_NAME)).toBe('token-abc');
    expect((prepared.input as Request).headers.get('content-type')).toBe('application/json');
    await expect((prepared.input as Request).json()).resolves.toEqual({ ok: true });
  });

  it('leaves safe Request objects untouched', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-abc`);
    const original = new Request('http://localhost/api/repository');

    const prepared = withCsrfForRequest(original);

    expect(prepared.input).toBe(original);
    expect(prepared.init).toBeUndefined();
  });

  it('merges init headers with Request headers when both are supplied', () => {
    stubDocumentCookie(`${CSRF_TOKEN_COOKIE_NAME}=token-xyz`);
    const original = new Request('http://localhost/api/repository', {
      method: 'POST',
      headers: { 'X-From-Request': '1' },
    });

    const prepared = withCsrfForRequest(original, {
      headers: { 'X-From-Init': '2' },
    });

    const headers = new Headers(prepared.init?.headers);
    expect(headers.get('x-from-request')).toBe('1');
    expect(headers.get('x-from-init')).toBe('2');
    expect(headers.get(CSRF_TOKEN_HEADER_NAME)).toBe('token-xyz');
  });
});
