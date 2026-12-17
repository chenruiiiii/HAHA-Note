import 'server-only';
import { ACCESS_TOKEN_COOKIE_NAME } from '@/constants/auth';

export function readAccessTokenFromRequest(request: Request): string | undefined {
  const header = request.headers.get('cookie');
  if (!header) {
    return undefined;
  }

  const parts = header.split(';');
  for (const part of parts) {
    const [key, ...rest] = part.trim().split('=');
    if (key === ACCESS_TOKEN_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }

  return undefined;
}
