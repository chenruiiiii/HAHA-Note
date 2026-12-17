import 'server-only';
import { cookies } from 'next/headers';
import { ACCESS_TOKEN_COOKIE_NAME } from '@/constants/auth';
import { verifyAccessToken } from '@/lib/auth-token';
import { findUserById } from '@/server/dal/user';
import type { SessionUser } from '@/server/dal/require-user';

/**
 * 将 access token 解析为数据库中的当前用户。
 * 角色和启用状态始终以数据库为准，避免旧 token 中的角色继续生效。
 */
export async function resolveCurrentUserFromToken(
  accessToken: string | undefined
): Promise<SessionUser | null> {
  const result = await verifyAccessToken(accessToken);

  if (!result.valid || !result.payload?.userId) {
    return null;
  }

  const user = await findUserById(result.payload.userId);

  if (!user || !user.enabled) {
    return null;
  }

  return {
    userId: user.id,
    username: user.username,
    role: String(user.role),
    nickname: user.nickname,
  };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  return resolveCurrentUserFromToken(cookieStore.get(ACCESS_TOKEN_COOKIE_NAME)?.value);
}
