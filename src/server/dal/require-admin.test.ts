import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyAccessTokenMock = vi.hoisted(() => vi.fn());
const findUserByIdMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));
vi.mock('@/lib/auth-token', () => ({ verifyAccessToken: verifyAccessTokenMock }));
vi.mock('@/server/dal/user', () => ({ findUserById: findUserByIdMock }));

import { requireAdmin } from './require-admin';
import { ForbiddenError, UnauthorizedError } from './errors';

const dbAdmin = {
  id: 'user-admin',
  username: 'admin',
  nickname: 'Admin',
  role: 'ADMIN',
  passwordHash: 'hash',
  enabled: true,
};

function makeRequest(token?: string) {
  const headers = token === undefined ? undefined : { cookie: `ha_note_access_token=${token}` };
  return new Request('http://localhost/api/performance', { headers });
}

function validToken(role: string) {
  return {
    valid: true,
    expired: false,
    payload: {
      userId: dbAdmin.id,
      username: dbAdmin.username,
      role,
      nickname: dbAdmin.nickname,
      type: 'access' as const,
      iat: 0,
      exp: 9999999999,
    },
  };
}

beforeEach(() => {
  verifyAccessTokenMock.mockReset();
  findUserByIdMock.mockReset();
});

describe('requireAdmin', () => {
  it('allows a database admin through', async () => {
    verifyAccessTokenMock.mockResolvedValue(validToken('ADMIN'));
    findUserByIdMock.mockResolvedValue(dbAdmin);

    await expect(requireAdmin(makeRequest('token'))).resolves.toMatchObject({ role: 'ADMIN' });
  });

  it('forbids a user whose JWT claims ADMIN but database says USER', async () => {
    verifyAccessTokenMock.mockResolvedValue(validToken('ADMIN'));
    findUserByIdMock.mockResolvedValue({ ...dbAdmin, role: 'USER' });

    await expect(requireAdmin(makeRequest('token'))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rejects a request with no access token cookie', async () => {
    verifyAccessTokenMock.mockResolvedValue({ valid: false, expired: false, payload: null });

    await expect(requireAdmin(makeRequest())).rejects.toBeInstanceOf(UnauthorizedError);
    expect(findUserByIdMock).not.toHaveBeenCalled();
  });

  it('rejects a disabled admin', async () => {
    verifyAccessTokenMock.mockResolvedValue(validToken('ADMIN'));
    findUserByIdMock.mockResolvedValue({ ...dbAdmin, enabled: false });

    await expect(requireAdmin(makeRequest('token'))).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects when the database user no longer exists', async () => {
    verifyAccessTokenMock.mockResolvedValue(validToken('ADMIN'));
    findUserByIdMock.mockResolvedValue(null);

    await expect(requireAdmin(makeRequest('token'))).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
