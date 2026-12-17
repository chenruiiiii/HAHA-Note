import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyAccessTokenMock = vi.hoisted(() => vi.fn());
const findUserByIdMock = vi.hoisted(() => vi.fn());
const cookiesMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: cookiesMock }));
vi.mock('@/lib/auth-token', () => ({ verifyAccessToken: verifyAccessTokenMock }));
vi.mock('@/server/dal/user', () => ({ findUserById: findUserByIdMock }));

import { getCurrentUser, resolveCurrentUserFromToken } from './current-user';

const dbAdmin = {
  id: 'user-admin',
  username: 'admin',
  nickname: 'Admin',
  role: 'ADMIN',
  passwordHash: 'hash',
  enabled: true,
};

const dbUser = {
  ...dbAdmin,
  id: 'user-regular',
  username: 'regular',
  nickname: 'Regular',
  role: 'USER',
};

function tokenPayload(role: string) {
  return {
    valid: true,
    expired: false,
    payload: {
      userId: 'user-1',
      username: 'tester',
      role,
      nickname: 'Tester',
      type: 'access' as const,
      iat: 0,
      exp: 9999999999,
    },
  };
}

beforeEach(() => {
  verifyAccessTokenMock.mockReset();
  findUserByIdMock.mockReset();
  cookiesMock.mockReset();
});

describe('resolveCurrentUserFromToken', () => {
  it('uses the database role even when the JWT claims a different role', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    findUserByIdMock.mockResolvedValue(dbUser);

    const user = await resolveCurrentUserFromToken('token');

    expect(user).toEqual({
      userId: dbUser.id,
      username: dbUser.username,
      role: 'USER',
      nickname: dbUser.nickname,
    });
    expect(findUserByIdMock).toHaveBeenCalledWith('user-1');
  });

  it('returns null for an invalid token without querying the database', async () => {
    verifyAccessTokenMock.mockResolvedValue({ valid: false, expired: false, payload: null });

    await expect(resolveCurrentUserFromToken('bad-token')).resolves.toBeNull();
    expect(findUserByIdMock).not.toHaveBeenCalled();
  });

  it('returns null when the database user is missing', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    findUserByIdMock.mockResolvedValue(null);

    await expect(resolveCurrentUserFromToken('token')).resolves.toBeNull();
  });

  it('returns null when the database user is disabled', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    findUserByIdMock.mockResolvedValue({ ...dbAdmin, enabled: false });

    await expect(resolveCurrentUserFromToken('token')).resolves.toBeNull();
  });
});

describe('getCurrentUser', () => {
  it('reads the access token cookie and resolves the current user', async () => {
    cookiesMock.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: 'cookie-token' }),
    });
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    findUserByIdMock.mockResolvedValue(dbAdmin);

    const user = await getCurrentUser();

    expect(verifyAccessTokenMock).toHaveBeenCalledWith('cookie-token');
    expect(user?.role).toBe('ADMIN');
  });

  it('returns null when the access token cookie is missing', async () => {
    cookiesMock.mockResolvedValue({ get: vi.fn().mockReturnValue(undefined) });
    verifyAccessTokenMock.mockResolvedValue({ valid: false, expired: false, payload: null });

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(verifyAccessTokenMock).toHaveBeenCalledWith(undefined);
  });
});
