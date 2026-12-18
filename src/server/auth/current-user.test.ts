import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyAccessTokenMock = vi.hoisted(() => vi.fn());
const validateAccessSessionMock = vi.hoisted(() => vi.fn());
const isPrismaBackendMock = vi.hoisted(() => vi.fn());
const cookiesMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: cookiesMock }));
vi.mock('@/lib/auth-token', () => ({ verifyAccessToken: verifyAccessTokenMock }));
vi.mock('@/server/auth/backend', () => ({ isPrismaBackend: isPrismaBackendMock }));
vi.mock('@/server/auth/session-service', () => ({
  validateAccessSession: validateAccessSessionMock,
}));

import { getCurrentUser, resolveCurrentUserFromToken } from './current-user';

const sessionUser = {
  userId: 'user-1',
  username: 'regular',
  role: 'USER',
  nickname: 'Regular',
};

function tokenPayload(role = 'USER', overrides: Record<string, unknown> = {}) {
  return {
    valid: true,
    expired: false,
    payload: {
      userId: 'user-1',
      sessionId: 'session-1',
      username: 'tester',
      role,
      nickname: 'Tester',
      type: 'access' as const,
      iat: 0,
      exp: 9999999999,
      ...overrides,
    },
  };
}

beforeEach(() => {
  verifyAccessTokenMock.mockReset();
  validateAccessSessionMock.mockReset();
  isPrismaBackendMock.mockReset();
  isPrismaBackendMock.mockReturnValue(true);
  cookiesMock.mockReset();
});

describe('resolveCurrentUserFromToken', () => {
  it('uses the live session and database role in Prisma mode', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    validateAccessSessionMock.mockResolvedValue(sessionUser);

    const user = await resolveCurrentUserFromToken('token');

    expect(user).toEqual(sessionUser);
    expect(validateAccessSessionMock).toHaveBeenCalledWith('user-1', 'session-1');
  });

  it('returns null for an invalid token without validating a session', async () => {
    verifyAccessTokenMock.mockResolvedValue({ valid: false, expired: false, payload: null });

    await expect(resolveCurrentUserFromToken('bad-token')).resolves.toBeNull();
    expect(validateAccessSessionMock).not.toHaveBeenCalled();
  });

  it('returns null when a token is not bound to a session', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('USER', { sessionId: undefined }));

    await expect(resolveCurrentUserFromToken('legacy-token')).resolves.toBeNull();
    expect(validateAccessSessionMock).not.toHaveBeenCalled();
  });

  it('returns null when the bound session is revoked, expired, or disabled', async () => {
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));
    validateAccessSessionMock.mockResolvedValue(null);

    await expect(resolveCurrentUserFromToken('token')).resolves.toBeNull();
  });

  it('keeps JWT claims in the non-Prisma compatibility mode', async () => {
    isPrismaBackendMock.mockReturnValue(false);
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('ADMIN'));

    const user = await resolveCurrentUserFromToken('token');

    expect(user).toEqual({
      userId: 'user-1',
      username: 'tester',
      role: 'ADMIN',
      nickname: 'Tester',
    });
    expect(validateAccessSessionMock).not.toHaveBeenCalled();
  });
});

describe('getCurrentUser', () => {
  it('reads the access token cookie and resolves the current user', async () => {
    cookiesMock.mockResolvedValue({
      get: vi.fn().mockReturnValue({ value: 'cookie-token' }),
    });
    verifyAccessTokenMock.mockResolvedValue(tokenPayload('USER'));
    validateAccessSessionMock.mockResolvedValue(sessionUser);

    const user = await getCurrentUser();

    expect(verifyAccessTokenMock).toHaveBeenCalledWith('cookie-token');
    expect(validateAccessSessionMock).toHaveBeenCalledWith('user-1', 'session-1');
    expect(user).toEqual(sessionUser);
  });

  it('returns null when the access token cookie is missing', async () => {
    cookiesMock.mockResolvedValue({ get: vi.fn().mockReturnValue(undefined) });
    verifyAccessTokenMock.mockResolvedValue({ valid: false, expired: false, payload: null });

    await expect(getCurrentUser()).resolves.toBeNull();
    expect(verifyAccessTokenMock).toHaveBeenCalledWith(undefined);
    expect(validateAccessSessionMock).not.toHaveBeenCalled();
  });
});
