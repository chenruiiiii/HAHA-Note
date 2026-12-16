import { describe, expect, it } from 'vitest';
import { EnvironmentValidationError, parseClientEnv, parseServerEnv } from './env';

const productionEnv = {
  NODE_ENV: 'production',
  DATA_BACKEND: 'prisma',
  DATABASE_URL: 'postgresql://user:password@localhost:5432/haha_note',
  AUTH_TOKEN_SECRET: 'a'.repeat(48),
  PASSWORD_PEPPER: 'b'.repeat(32),
};

describe('environment validation', () => {
  it('accepts a complete production server environment', () => {
    expect(parseServerEnv(productionEnv)).toMatchObject({ NODE_ENV: 'production' });
  });

  it('requires a database URL for the Prisma backend', () => {
    expect(() => parseServerEnv({ NODE_ENV: 'test', DATA_BACKEND: 'prisma' })).toThrow(
      'DATABASE_URL: required when DATA_BACKEND=prisma'
    );
  });

  it('requires strong non-placeholder production secrets', () => {
    expect(() =>
      parseServerEnv({
        ...productionEnv,
        AUTH_TOKEN_SECRET: 'dev-only-auth-token-secret-change-me',
        PASSWORD_PEPPER: 'replace-with-a-strong-pepper',
      })
    ).toThrow(EnvironmentValidationError);
  });

  it('validates public client configuration without exposing server values', () => {
    expect(
      parseClientEnv({
        NEXT_PUBLIC_APP_API_URL: '/api',
        NEXT_PUBLIC_BASE_URL: 'https://haha-note.example.com',
        NEXT_PUBLIC_RUM_SAMPLE_RATE: '0.1',
      })
    ).toMatchObject({ NEXT_PUBLIC_RUM_SAMPLE_RATE: '0.1' });

    expect(() => parseClientEnv({ NEXT_PUBLIC_RUM_SAMPLE_RATE: '2' })).toThrow(
      'NEXT_PUBLIC_RUM_SAMPLE_RATE: must be between 0 and 1'
    );
  });
});