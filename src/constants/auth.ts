export const ACCESS_TOKEN_COOKIE_NAME = 'ha_note_access_token';
export const REFRESH_TOKEN_COOKIE_NAME = 'ha_note_refresh_token';
export const LOGIN_ROUTE = '/login';
export const AUTH_WHITELIST: string[] = [];
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 15;
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;
export const ACCESS_TOKEN_REFRESH_THRESHOLD_SECONDS = 60 * 5;

export const CSRF_TOKEN_COOKIE_NAME = 'ha_note_csrf_token';
export const CSRF_TOKEN_HEADER_NAME = 'x-csrf-token';
export const CSRF_TOKEN_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
export const SAFE_HTTP_METHODS = ['GET', 'HEAD', 'OPTIONS'] as const;

export const AUTH_INTERNAL_PUBLIC_PATHS = [LOGIN_ROUTE, '/login', '/favicon.ico'];
