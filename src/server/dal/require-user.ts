import 'server-only';
import { resolveCurrentUserFromToken } from '@/server/auth/current-user';
import { readAccessTokenFromRequest } from '@/server/auth/request-user';
import type { SessionUser } from '@/server/auth/session-user';
import { UnauthorizedError } from './errors';

export { UnauthorizedError };
export type { SessionUser };

export async function requireUser(request: Request): Promise<SessionUser> {
  const token = readAccessTokenFromRequest(request);
  const user = await resolveCurrentUserFromToken(token);

  if (!user) {
    throw new UnauthorizedError('登录状态已失效，请重新登录');
  }

  return user;
}
