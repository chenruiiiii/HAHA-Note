import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveCurrentUserFromTokenMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth/current-user', () => ({
  resolveCurrentUserFromToken: resolveCurrentUserFromTokenMock,
}));

import { UnauthorizedError } from './errors';
import { requireUser } from './require-user';

const sessionUser = {
  userId: 'user-1',
  username: 'tester',
  nickname: 'Tester',
  role: 'USER',
};

function makeRequest(token?: string) {
  const headers = token === undefined ? undefined : { cookie: `ha_note_access_token=${token}` };
  return new Request('http://localhost/api/repository', { headers });
}

beforeEach(() => {
  resolveCurrentUserFromTokenMock.mockReset();
});

describe('requireUser', () => {
  it('returns the database-backed live session user', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(sessionUser);

    await expect(requireUser(makeRequest('token'))).resolves.toEqual(sessionUser);
    expect(resolveCurrentUserFromTokenMock).toHaveBeenCalledWith('token');
  });

  it('rejects a revoked, expired, disabled, or missing session', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(null);

    await expect(requireUser(makeRequest('token'))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('passes undefined when the access token cookie is absent', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(null);

    await expect(requireUser(makeRequest())).rejects.toBeInstanceOf(UnauthorizedError);
    expect(resolveCurrentUserFromTokenMock).toHaveBeenCalledWith(undefined);
  });
});
