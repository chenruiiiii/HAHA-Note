import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithAuth } from './http';

const axiosPostMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/performance', () => ({
  getBudget: vi.fn(),
  rateMetric: vi.fn(),
  trackPerformance: vi.fn(),
}));

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  const instance = {
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  };

  return {
    ...actual,
    default: {
      ...actual.default,
      create: vi.fn(() => instance),
      post: axiosPostMock,
    },
  };
});

const fetchMock = vi.fn();
const assignMock = vi.fn();

function jsonResponse(status: number) {
  return new Response('{}', {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  assignMock.mockReset();
  axiosPostMock.mockReset().mockResolvedValue({ data: { code: 200 } });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', {
    location: {
      origin: 'http://localhost:3000',
      pathname: '/ai-chat/123',
      search: '?from=test',
      assign: assignMock,
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchWithAuth', () => {
  it('returns a successful response without refreshing', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200));

    const response = await fetchWithAuth('/api/repository');

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('refreshes once and retries the original request after a 401', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401))
      .mockResolvedValueOnce(jsonResponse(200));

    const response = await fetchWithAuth('/api/repository', { method: 'POST', body: '{}' });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', body: '{}' });
  });

  it('redirects without another refresh when the retry is still unauthorized', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401));

    const response = await fetchWithAuth('/api/repository');

    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(assignMock).toHaveBeenCalledWith(
      `http://localhost:3000/login?redirect=${encodeURIComponent('/ai-chat/123?from=test')}`
    );
  });

  it('does not refresh or redirect for login credential failures', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401));

    const response = await fetchWithAuth('/api/login', { method: 'POST', body: '{}' });

    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(axios.post).not.toHaveBeenCalled();
    expect(assignMock).not.toHaveBeenCalled();
  });

  it('attaches the CSRF header to state-changing requests when the cookie is present', async () => {
    vi.stubGlobal('document', { cookie: 'ha_note_csrf_token=csrf-token-123' });
    fetchMock.mockResolvedValue(jsonResponse(200));

    await fetchWithAuth('/api/repository', { method: 'POST', body: '{}' });

    const [, init] = fetchMock.mock.calls[0];
    expect(new Headers(init.headers).get('x-csrf-token')).toBe('csrf-token-123');
  });

  it('does not attach the CSRF header to safe requests', async () => {
    vi.stubGlobal('document', { cookie: 'ha_note_csrf_token=csrf-token-123' });
    fetchMock.mockResolvedValue(jsonResponse(200));

    await fetchWithAuth('/api/repository');

    expect(fetchMock.mock.calls[0][1]).toBeUndefined();
  });
});
