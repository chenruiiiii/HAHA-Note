import 'server-only';
import { resolveCurrentUserFromToken } from '@/server/auth/current-user';
import { readAccessTokenFromRequest } from '@/server/auth/request-user';
import { ForbiddenError, UnauthorizedError } from './errors';
import type { SessionUser } from './require-user';

export async function requireAdmin(request: Request): Promise<SessionUser> {
  const token = readAccessTokenFromRequest(request);
  const user = await resolveCurrentUserFromToken(token);

  if (!user) {
    throw new UnauthorizedError('登录状态已失效，请重新登录');
  }

  if (user.role !== 'ADMIN') {
    throw new ForbiddenError('仅管理员可访问性能监控');
  }

  return user;
}
