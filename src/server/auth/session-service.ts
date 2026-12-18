import 'server-only';
import crypto from 'node:crypto';
import { REFRESH_TOKEN_TTL_SECONDS } from '@/constants/auth';
import { getPrisma } from '@/lib/prisma';
import type { SessionUser } from './session-user';

export const SESSION_LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export type AuthSessionUser = SessionUser;

export interface AuthSessionIdentity {
  user: AuthSessionUser;
  sessionId: string;
}

interface SessionActivityRecord {
  userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
  lastSeenAt: Date | null;
  user: {
    id: string;
    username: string;
    role: unknown;
    nickname: string;
    enabled: boolean;
  };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

function toSessionUser(user: {
  id: string;
  username: string;
  role: unknown;
  nickname: string;
}): AuthSessionUser {
  return {
    userId: user.id,
    username: user.username,
    role: String(user.role),
    nickname: user.nickname,
  };
}

function isActiveSession(session: SessionActivityRecord, now: Date): boolean {
  return session.revokedAt === null && session.expiresAt > now && session.user.enabled;
}

export function shouldUpdateSessionLastSeen(
  lastSeenAt: Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastSeenAt) {
    return true;
  }

  return now.getTime() - lastSeenAt.getTime() >= SESSION_LAST_SEEN_UPDATE_INTERVAL_MS;
}

async function touchSessionLastSeenAt(
  sessionId: string,
  lastSeenAt: Date | null,
  now: Date
): Promise<void> {
  if (!shouldUpdateSessionLastSeen(lastSeenAt, now)) {
    return;
  }

  const staleBefore = new Date(now.getTime() - SESSION_LAST_SEEN_UPDATE_INTERVAL_MS);

  await getPrisma().session.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
      OR: [{ lastSeenAt: null }, { lastSeenAt: { lte: staleBefore } }],
    },
    data: {
      lastSeenAt: now,
    },
  });
}

export async function createAuthSession(
  userId: string,
  userAgent?: string | null,
  ipHash?: string | null
) {
  const prisma = getPrisma();
  const now = new Date();
  const refreshToken = createRefreshToken();

  const session = await prisma.session.create({
    data: {
      userId,
      refreshTokenHash: hashToken(refreshToken),
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      lastSeenAt: now,
      userAgent: userAgent?.slice(0, 500) ?? null,
      ipHash: ipHash?.slice(0, 64) ?? null,
    },
  });

  return { refreshToken, session };
}

export async function rotateAuthSession(
  refreshToken: string,
  userAgent?: string | null,
  ipHash?: string | null
) {
  const prisma = getPrisma();
  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: hashToken(refreshToken) },
    include: { user: true },
  });

  if (!session || !isActiveSession(session, now)) {
    return null;
  }

  const nextRefreshToken = createRefreshToken();
  const shouldTouchLastSeen = shouldUpdateSessionLastSeen(session.lastSeenAt, now);
  const updated = await prisma.session.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(nextRefreshToken),
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      revokedAt: null,
      ...(shouldTouchLastSeen ? { lastSeenAt: now } : {}),
      userAgent: userAgent?.slice(0, 500) ?? session.userAgent,
      ipHash: ipHash?.slice(0, 64) ?? session.ipHash,
    },
  });

  return {
    user: toSessionUser(session.user),
    refreshToken: nextRefreshToken,
    sessionId: updated.id,
    session: updated,
  };
}

export async function findAuthSessionByRefreshToken(
  refreshToken: string
): Promise<AuthSessionIdentity | null> {
  const prisma = getPrisma();
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: hashToken(refreshToken) },
    include: { user: true },
  });

  if (!session || !isActiveSession(session, new Date())) {
    return null;
  }

  return {
    user: toSessionUser(session.user),
    sessionId: session.id,
  };
}

export async function validateAccessSession(
  userId: string,
  sessionId: string
): Promise<AuthSessionUser | null> {
  if (!userId || !sessionId) {
    return null;
  }

  const prisma = getPrisma();
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: true },
  });
  const now = new Date();

  if (!session || session.userId !== userId || !isActiveSession(session, now)) {
    return null;
  }

  try {
    await touchSessionLastSeenAt(session.id, session.lastSeenAt, now);
  } catch (error) {
    // 活跃时间是辅助审计信息，更新失败不应阻断已通过安全校验的请求。
    console.error('[auth session] failed to update lastSeenAt', error);
  }

  return toSessionUser(session.user);
}

export async function revokeAuthSession(refreshToken: string): Promise<void> {
  const prisma = getPrisma();

  await prisma.session.updateMany({
    where: {
      refreshTokenHash: hashToken(refreshToken),
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}

export async function revokeAllUserSessions(userId: string): Promise<number> {
  const prisma = getPrisma();
  const result = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return result.count;
}
