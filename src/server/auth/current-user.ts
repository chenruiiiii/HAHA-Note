import 'server-only';
import { cookies } from 'next/headers';
import { ACCESS_TOKEN_COOKIE_NAME } from '@/constants/auth';
import { verifyAccessToken } from '@/lib/auth-token';
import { isPrismaBackend } from '@/server/auth/backend';
import { validateAccessSession } from '@/server/auth/session-service';
import type { SessionUser } from '@/server/auth/session-user';

/**
 * 将 access token 解析为当前会话用户。
 * Prisma 后端会实时核验 Session 是否仍有效、用户是否启用，并以数据库角色为准。
 */
export async function resolveCurrentUserFromToken(
  accessToken: string | undefined
): Promise<SessionUser | null> {
  const result = await verifyAccessToken(accessToken);

  if (!result.valid || !result.payload?.userId || !result.payload.sessionId) {
    return null;
  }

  if (isPrismaBackend()) {
    const user = await validateAccessSession(result.payload.userId, result.payload.sessionId);

    if (!user) {
      return null;
    }

    return {
      userId: user.userId,
      username: user.username,
      role: user.role,
      nickname: user.nickname,
    };
  }

  return {
    userId: result.payload.userId,
    username: result.payload.username,
    role: result.payload.role,
    nickname: result.payload.nickname,
  };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  return resolveCurrentUserFromToken(cookieStore.get(ACCESS_TOKEN_COOKIE_NAME)?.value);
}
