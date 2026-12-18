import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolveCurrentUserFromTokenMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/server/auth/current-user', () => ({
  resolveCurrentUserFromToken: resolveCurrentUserFromTokenMock,
}));

import { requireAdmin } from './require-admin';
import { ForbiddenError, UnauthorizedError } from './errors';

const adminUser = {
  userId: 'user-admin',
  username: 'admin',
  nickname: 'Admin',
  role: 'ADMIN',
};

const regularUser = {
  ...adminUser,
  userId: 'user-regular',
  username: 'regular',
  nickname: 'Regular',
  role: 'USER',
};

function makeRequest(token?: string) {
  const headers = token === undefined ? undefined : { cookie: `ha_note_access_token=${token}` };
  return new Request('http://localhost/api/performance', { headers });
}

beforeEach(() => {
  resolveCurrentUserFromTokenMock.mockReset();
});

describe('requireAdmin', () => {
  it('allows an admin resolved from the live session through', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(adminUser);

    await expect(requireAdmin(makeRequest('token'))).resolves.toEqual(adminUser);
    expect(resolveCurrentUserFromTokenMock).toHaveBeenCalledWith('token');
  });

  it('forbids a regular user', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(regularUser);

    await expect(requireAdmin(makeRequest('token'))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects a revoked, disabled, or missing session user', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(null);

    await expect(requireAdmin(makeRequest('token'))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects a request with no access token cookie', async () => {
    resolveCurrentUserFromTokenMock.mockResolvedValue(null);

    await expect(requireAdmin(makeRequest())).rejects.toBeInstanceOf(UnauthorizedError);
    expect(resolveCurrentUserFromTokenMock).toHaveBeenCalledWith(undefined);
  });
});
