import 'server-only';
import { verifyAccessToken } from '@/lib/auth-token';
import { readAccessTokenFromRequest } from '@/server/auth/request-user';
import { UnauthorizedError } from './errors';

export { UnauthorizedError };

export interface SessionUser {
  userId: string;
  username: string;
  role: string;
  nickname: string;
}

export async function requireUser(request: Request): Promise<SessionUser> {
  const token = readAccessTokenFromRequest(request);
  const result = await verifyAccessToken(token);

  if (!result.valid || !result.payload?.userId) {
    throw new UnauthorizedError();
  }

  return {
    userId: result.payload.userId,
    username: result.payload.username,
    role: result.payload.role,
    nickname: result.payload.nickname,
  };
}
