import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findAuthSessionByRefreshToken } from './session-service';

const findUniqueMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({
  getPrisma: () => ({ session: { findUnique: findUniqueMock } }),
}));

const user = {
  id: 'user-1',
  username: 'tester',
  role: 'USER',
  nickname: 'Tester',
  enabled: true,
};

beforeEach(() => {
  findUniqueMock.mockReset();
});

describe('findAuthSessionByRefreshToken', () => {
  it('returns the user for an active session', async () => {
    findUniqueMock.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user,
    });

    await expect(findAuthSessionByRefreshToken('refresh-token')).resolves.toEqual({
      userId: user.id,
      username: user.username,
      role: user.role,
      nickname: user.nickname,
    });
  });

  it.each([
    ['missing', null],
    [
      'expired',
      { revokedAt: null, expiresAt: new Date(Date.now() - 1_000), user },
    ],
    [
      'revoked',
      { revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000), user },
    ],
    [
      'disabled user',
      {
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: { ...user, enabled: false },
      },
    ],
  ])('rejects a %s session', async (_case, session) => {
    findUniqueMock.mockResolvedValue(session);

    await expect(findAuthSessionByRefreshToken('refresh-token')).resolves.toBeNull();
  });
});
