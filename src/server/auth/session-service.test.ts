import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_TOKEN_TTL_SECONDS } from '@/constants/auth';
import {
  createAuthSession,
  findAuthSessionByRefreshToken,
  revokeAllUserSessions,
  revokeAuthSession,
  rotateAuthSession,
  SESSION_LAST_SEEN_UPDATE_INTERVAL_MS,
  shouldUpdateSessionLastSeen,
  validateAccessSession,
} from './session-service';

const getPrismaMock = vi.hoisted(() => vi.fn());
const findUniqueMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
const updateMock = vi.hoisted(() => vi.fn());
const updateManyMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({ getPrisma: getPrismaMock }));

const NOW = new Date('2026-12-18T12:00:00.000Z');
const user = {
  id: 'user-1',
  username: 'tester',
  role: 'USER',
  nickname: 'Tester',
  enabled: true,
};

function activeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'session-1',
    userId: user.id,
    revokedAt: null,
    expiresAt: new Date(NOW.getTime() + 60_000),
    lastSeenAt: new Date(NOW.getTime() - 60_000),
    user,
    ...overrides,
  };
}

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  findUniqueMock.mockReset();
  createMock.mockReset();
  updateMock.mockReset();
  updateManyMock.mockReset();
  getPrismaMock.mockReset();
  getPrismaMock.mockReturnValue({
    session: {
      findUnique: findUniqueMock,
      create: createMock,
      update: updateMock,
      updateMany: updateManyMock,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('shouldUpdateSessionLastSeen', () => {
  it('updates the first observed activity', () => {
    expect(shouldUpdateSessionLastSeen(null, NOW)).toBe(true);
  });

  it('skips writes inside the five-minute window', () => {
    expect(
      shouldUpdateSessionLastSeen(
        new Date(NOW.getTime() - SESSION_LAST_SEEN_UPDATE_INTERVAL_MS + 1),
        NOW
      )
    ).toBe(false);
  });

  it('allows a write at and after the five-minute boundary', () => {
    expect(
      shouldUpdateSessionLastSeen(
        new Date(NOW.getTime() - SESSION_LAST_SEEN_UPDATE_INTERVAL_MS),
        NOW
      )
    ).toBe(true);
  });
});

describe('createAuthSession', () => {
  it('stores only a refresh-token hash and initializes lastSeenAt', async () => {
    createMock.mockResolvedValue({ id: 'session-1' });

    const result = await createAuthSession('user-1', 'test-agent', '127.0.0.1');

    expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(result.session).toEqual({ id: 'session-1' });
    expect(createMock).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        refreshTokenHash: hashToken(result.refreshToken),
        expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
        lastSeenAt: NOW,
        userAgent: 'test-agent',
        ipHash: '127.0.0.1',
      },
    });
    expect(hashToken(result.refreshToken)).not.toBe(result.refreshToken);
  });
});

describe('rotateAuthSession', () => {
  it('rotates the refresh token while preserving the session identity', async () => {
    const current = activeSession({ lastSeenAt: new Date(NOW.getTime() - 60_000) });
    findUniqueMock.mockResolvedValue(current);
    updateMock.mockResolvedValue({ id: current.id });

    const result = await rotateAuthSession('old-refresh-token', 'new-agent', '10.0.0.1');

    expect(result).not.toBeNull();
    expect(result?.sessionId).toBe(current.id);
    expect(result?.user).toEqual({
      userId: user.id,
      username: user.username,
      role: user.role,
      nickname: user.nickname,
    });
    expect(result?.refreshToken).not.toBe('old-refresh-token');
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: current.id },
      data: {
        refreshTokenHash: hashToken(result!.refreshToken),
        expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
        revokedAt: null,
        userAgent: 'new-agent',
        ipHash: '10.0.0.1',
      },
    });
    expect(findUniqueMock).toHaveBeenCalledWith({
      where: { refreshTokenHash: hashToken('old-refresh-token') },
      include: { user: true },
    });
  });

  it('records refresh activity when lastSeenAt is stale', async () => {
    const current = activeSession({
      lastSeenAt: new Date(NOW.getTime() - SESSION_LAST_SEEN_UPDATE_INTERVAL_MS),
    });
    findUniqueMock.mockResolvedValue(current);
    updateMock.mockResolvedValue({ id: current.id });

    await rotateAuthSession('old-refresh-token');

    expect(updateMock.mock.calls[0][0].data.lastSeenAt).toEqual(NOW);
  });

  it.each([
    ['missing', null],
    ['revoked', activeSession({ revokedAt: new Date(NOW.getTime() - 1_000) })],
    ['expired', activeSession({ expiresAt: NOW })],
    ['disabled user', activeSession({ user: { ...user, enabled: false } })],
  ])('rejects a %s session without rotating it', async (_case, session) => {
    findUniqueMock.mockResolvedValue(session);

    await expect(rotateAuthSession('refresh-token')).resolves.toBeNull();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe('findAuthSessionByRefreshToken', () => {
  it('returns the active session identity and normalized user', async () => {
    const current = activeSession();
    findUniqueMock.mockResolvedValue(current);

    await expect(findAuthSessionByRefreshToken('refresh-token')).resolves.toEqual({
      sessionId: current.id,
      user: {
        userId: user.id,
        username: user.username,
        role: user.role,
        nickname: user.nickname,
      },
    });
    expect(findUniqueMock).toHaveBeenCalledWith({
      where: { refreshTokenHash: hashToken('refresh-token') },
      include: { user: true },
    });
  });

  it.each([
    ['missing', null],
    ['expired', activeSession({ expiresAt: NOW })],
    ['revoked', activeSession({ revokedAt: new Date(NOW.getTime() - 1_000) })],
    ['disabled user', activeSession({ user: { ...user, enabled: false } })],
  ])('rejects a %s session', async (_case, session) => {
    findUniqueMock.mockResolvedValue(session);

    await expect(findAuthSessionByRefreshToken('refresh-token')).resolves.toBeNull();
  });
});

describe('validateAccessSession', () => {
  it('validates a live session and returns database-backed user data', async () => {
    const current = activeSession();
    findUniqueMock.mockResolvedValue(current);

    await expect(validateAccessSession(user.id, current.id)).resolves.toEqual({
      userId: user.id,
      username: user.username,
      role: user.role,
      nickname: user.nickname,
    });
    expect(findUniqueMock).toHaveBeenCalledWith({
      where: { id: current.id },
      include: { user: true },
    });
    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it('writes lastSeenAt when the session has no previous activity', async () => {
    const current = activeSession({ lastSeenAt: null });
    findUniqueMock.mockResolvedValue(current);
    updateManyMock.mockResolvedValue({ count: 1 });

    await expect(validateAccessSession(user.id, current.id)).resolves.toMatchObject({
      userId: user.id,
    });
    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        id: current.id,
        revokedAt: null,
        OR: [
          { lastSeenAt: null },
          {
            lastSeenAt: {
              lte: new Date(NOW.getTime() - SESSION_LAST_SEEN_UPDATE_INTERVAL_MS),
            },
          },
        ],
      },
      data: { lastSeenAt: NOW },
    });
  });

  it('does not write lastSeenAt again inside the five-minute window', async () => {
    const current = activeSession({ lastSeenAt: new Date(NOW.getTime() - 60_000) });
    findUniqueMock.mockResolvedValue(current);

    await validateAccessSession(user.id, current.id);

    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it('keeps authenticated requests working if activity tracking fails', async () => {
    const current = activeSession({ lastSeenAt: null });
    findUniqueMock.mockResolvedValue(current);
    updateManyMock.mockRejectedValue(new Error('temporary write failure'));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(validateAccessSession(user.id, current.id)).resolves.toMatchObject({
      userId: user.id,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[auth session] failed to update lastSeenAt',
      expect.any(Error)
    );
  });

  it.each([
    ['missing', null],
    ['expired', activeSession({ expiresAt: NOW })],
    ['revoked', activeSession({ revokedAt: new Date(NOW.getTime() - 1_000) })],
    ['disabled user', activeSession({ user: { ...user, enabled: false } })],
  ])('rejects a %s session', async (_case, session) => {
    findUniqueMock.mockResolvedValue(session);

    await expect(validateAccessSession(user.id, 'session-1')).resolves.toBeNull();
    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it('rejects a session that belongs to a different user', async () => {
    findUniqueMock.mockResolvedValue(activeSession({ userId: 'another-user' }));

    await expect(validateAccessSession(user.id, 'session-1')).resolves.toBeNull();
    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it('rejects empty identifiers without querying the database', async () => {
    await expect(validateAccessSession('', 'session-1')).resolves.toBeNull();
    await expect(validateAccessSession(user.id, '')).resolves.toBeNull();
    expect(findUniqueMock).not.toHaveBeenCalled();
  });
});

describe('session revocation', () => {
  it('revokes only the matching active refresh session', async () => {
    await revokeAuthSession('refresh-token');

    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        refreshTokenHash: hashToken('refresh-token'),
        revokedAt: null,
      },
      data: { revokedAt: NOW },
    });
  });

  it('revokes every active session for a user after password reset or account takeover', async () => {
    updateManyMock.mockResolvedValue({ count: 3 });

    await expect(revokeAllUserSessions(user.id)).resolves.toBe(3);
    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        userId: user.id,
        revokedAt: null,
      },
      data: { revokedAt: NOW },
    });
  });
});
