import {
  ACCESS_TOKEN_COOKIE_NAME,
  LOGIN_ROUTE,
  REFRESH_TOKEN_COOKIE_NAME,
  isPublicAuthPath,
  shouldBypassAuth,
} from '@/middleware/auth';
import {
  clearAuthCookies,
  createAccessToken,
  createRefreshToken,
  getAccessTokenCookieOptions,
  getRefreshTokenCookieOptions,
  shouldRefreshAccessToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '@/lib/auth-token';
import {
  findAuthSessionByRefreshToken,
  validateAccessSession,
} from '@/server/auth/session-service';
import type { SessionUser } from '@/server/auth/session-user';
import { ensureCsrfCookie, validateCsrfRequest } from '@/server/http/csrf';
import { NextRequest, NextResponse } from 'next/server';

const AI_MODELS_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';

export async function proxy(request: NextRequest) {
  const csrfResult = validateCsrfRequest(request);

  if (!csrfResult.ok) {
    const response = csrfFailureResponse();
    ensureCsrfCookie(response, request);
    return response;
  }

  const response = await authProxyWithLogin(request);
  ensureCsrfCookie(response, request);

  if (request.nextUrl.pathname === '/api/ai-models' && response.status === 200) {
    response.headers.set('Cache-Control', AI_MODELS_CACHE_CONTROL);
  }

  return response;
}

function csrfFailureResponse() {
  const response = NextResponse.json(
    { code: 403, data: null, message: '请求校验失败，请刷新页面后重试' },
    { status: 403 }
  );
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Pragma', 'no-cache');
  return response;
}

export async function authProxyWithLogin(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isPrismaBackend = process.env.DATA_BACKEND === 'prisma';

  if (shouldBypassAuth(pathname) || isPublicAuthPath(pathname)) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE_NAME)?.value;
  const accessResult = await verifyAccessToken(accessToken);

  if (accessResult.valid && accessResult.payload) {
    if (isPrismaBackend) {
      const sessionUser = await validateProxyAccessSession(
        accessResult.payload.userId,
        accessResult.payload.sessionId
      );

      if (sessionUser) {
        return NextResponse.next();
      }
    } else if (!shouldRefreshAccessToken(accessResult.payload.exp)) {
      return NextResponse.next();
    }
  }

  if (isPrismaBackend) {
    const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE_NAME)?.value;

    if (refreshToken) {
      try {
        const identity = await findAuthSessionByRefreshToken(refreshToken);

        // Session 已过期、撤销或用户被禁用时，不能仅凭 Cookie 存在就放行。
        // 这里只补发 access token，不轮换 refresh token，避免与并发刷新互相失效。
        if (identity) {
          const nextAccessToken = await createAccessToken({
            ...identity.user,
            sessionId: identity.sessionId,
          });

          return createSessionProgressResponse(request, { accessToken: nextAccessToken });
        }
      } catch (error) {
        console.error('[auth proxy] failed to validate refresh session', error);
      }
    }
  } else {
    const refreshedResponse = await tryRefreshSession(request);
    if (refreshedResponse) {
      return refreshedResponse;
    }
  }

  const loginUrl = new URL(LOGIN_ROUTE, request.url);
  const redirectTarget = `${pathname}${search}`;
  loginUrl.searchParams.set('redirect', redirectTarget);

  const response = NextResponse.redirect(loginUrl);
  clearAuthCookies(response);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|monitoring).*)'],
};

async function validateProxyAccessSession(
  userId: string,
  sessionId: string
): Promise<SessionUser | null> {
  try {
    return await validateAccessSession(userId, sessionId);
  } catch (error) {
    console.error('[auth proxy] failed to validate access session', error);
    return null;
  }
}

async function tryRefreshSession(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE_NAME)?.value;

  if (!refreshToken) {
    return null;
  }

  const refreshResult = await verifyRefreshToken(refreshToken);

  if (!refreshResult.valid || !refreshResult.payload?.userId || !refreshResult.payload.sessionId) {
    return null;
  }

  const tokenUser = {
    userId: refreshResult.payload.userId,
    sessionId: refreshResult.payload.sessionId,
    username: refreshResult.payload.username,
    role: refreshResult.payload.role,
    nickname: refreshResult.payload.nickname,
  };
  const [nextAccessToken, nextRefreshToken] = await Promise.all([
    createAccessToken(tokenUser),
    createRefreshToken(tokenUser),
  ]);

  return createSessionProgressResponse(request, {
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
  });
}

function replaceRequestCookie(headers: Headers, name: string, value: string): void {
  const nextCookies = (headers.get('cookie') ?? '')
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => {
      const separatorIndex = item.indexOf('=');
      return separatorIndex <= 0 || item.slice(0, separatorIndex).trim() !== name;
    });

  nextCookies.push(`${name}=${value}`);
  headers.set('cookie', nextCookies.join('; '));
}

function createSessionProgressResponse(
  request: NextRequest,
  tokens: { accessToken?: string; refreshToken?: string }
): NextResponse {
  const requestHeaders = new Headers(request.headers);

  if (tokens.accessToken) {
    replaceRequestCookie(requestHeaders, ACCESS_TOKEN_COOKIE_NAME, tokens.accessToken);
  }

  if (tokens.refreshToken) {
    replaceRequestCookie(requestHeaders, REFRESH_TOKEN_COOKIE_NAME, tokens.refreshToken);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  if (tokens.accessToken) {
    response.cookies.set({
      name: ACCESS_TOKEN_COOKIE_NAME,
      value: tokens.accessToken,
      ...getAccessTokenCookieOptions(),
    });
  }

  if (tokens.refreshToken) {
    response.cookies.set({
      name: REFRESH_TOKEN_COOKIE_NAME,
      value: tokens.refreshToken,
      ...getRefreshTokenCookieOptions(),
    });
  }

  return response;
}
