import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireAdminMock = vi.hoisted(() => vi.fn());
const listPerformanceEventsMock = vi.hoisted(() => vi.fn());
const savePerformanceEventMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/dal/require-admin', () => ({ requireAdmin: requireAdminMock }));
vi.mock('@/server/dal/performance', () => ({
  listPerformanceEvents: listPerformanceEventsMock,
  savePerformanceEvent: savePerformanceEventMock,
}));
vi.mock('@/server/auth/backend', () => ({ isPrismaBackend: () => true }));

import { GET } from '../../../app/api/performance/route';
import { ForbiddenError, UnauthorizedError } from '@/server/dal/errors';

function makeRequest(query = '') {
  return new Request(`http://localhost/api/performance${query}`);
}

beforeEach(() => {
  requireAdminMock.mockReset();
  listPerformanceEventsMock.mockReset();
  savePerformanceEventMock.mockReset();
});

describe('GET /api/performance', () => {
  it('returns 401 with private cache headers when unauthenticated', async () => {
    requireAdminMock.mockRejectedValue(new UnauthorizedError());

    const response = await GET(makeRequest());

    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(listPerformanceEventsMock).not.toHaveBeenCalled();
  });

  it('returns 403 with private cache headers when not an admin', async () => {
    requireAdminMock.mockRejectedValue(new ForbiddenError());

    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(listPerformanceEventsMock).not.toHaveBeenCalled();
  });

  it('returns dashboard data with private cache headers for an admin', async () => {
    requireAdminMock.mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' });
    listPerformanceEventsMock.mockResolvedValue([
      {
        event: 'web_vital',
        metric_name: 'LCP',
        duration_ms: 1800,
        route: '/',
        timestamp: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const response = await GET(makeRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(body.data.overview.lcp).toMatchObject({ p75: 1800, budget: 2500, rating: 'good' });
    expect(body.data.totals.updated_at).toBe('2026-01-01T00:00:00.000Z');
  });

  it('caps the hours window at 720 hours and the query limit at 1200', async () => {
    requireAdminMock.mockResolvedValue({ userId: 'admin-1', role: 'ADMIN' });
    listPerformanceEventsMock.mockResolvedValue([]);

    await GET(makeRequest('?hours=99999'));

    expect(listPerformanceEventsMock).toHaveBeenCalledTimes(1);
    const filters = listPerformanceEventsMock.mock.calls[0][0];
    expect(filters.take).toBe(1200);
    const expectedSince = Date.now() - 720 * 60 * 60 * 1000;
    expect(Math.abs(filters.since.getTime() - expectedSince)).toBeLessThan(5000);
  });
});

