import { z } from 'zod';

type RawEnv = Record<string, string | undefined>;

const optionalTrimmedString = z.string().trim().min(1).optional();
const optionalUrl = z.string().trim().url().optional();

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATA_BACKEND: z.enum(['mongodb', 'prisma']).optional(),
    DATABASE_URL: optionalTrimmedString,
    MIGRATION_DATABASE_URL: optionalTrimmedString,
    MONGODB_URI: optionalTrimmedString,
    APP_MONGODB_MONGODB_URI: optionalTrimmedString,
    MONGODB_URL: optionalTrimmedString,
    AUTH_TOKEN_SECRET: optionalTrimmedString,
    PASSWORD_PEPPER: optionalTrimmedString,
    AI_PROVIDER_BASE_URL: optionalUrl,
    AI_PROVIDER_API_KEY: optionalTrimmedString,
    DEEPSEEK_API_KEY: optionalTrimmedString,
    SENTRY_DISABLED: z.enum(['true', 'false']).optional(),
    VERCEL_ENV: z.enum(['development', 'preview', 'production']).optional(),
  })
  .superRefine((env, ctx) => {
    const backend = env.DATA_BACKEND ?? 'mongodb';

    if (backend === 'prisma' && !env.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'required when DATA_BACKEND=prisma',
      });
    }

    if (
      backend === 'mongodb' &&
      !env.MONGODB_URI &&
      !env.APP_MONGODB_MONGODB_URI &&
      !env.MONGODB_URL
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'required when using the legacy MongoDB backend',
      });
    }

    if (env.NODE_ENV === 'production') {
      if (!env.AUTH_TOKEN_SECRET || env.AUTH_TOKEN_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['AUTH_TOKEN_SECRET'],
          message: 'must contain at least 32 characters in production',
        });
      }

      if (!env.PASSWORD_PEPPER || env.PASSWORD_PEPPER.length < 16) {
        ctx.addIssue({
          code: 'custom',
          path: ['PASSWORD_PEPPER'],
          message: 'must contain at least 16 characters in production',
        });
      }

      for (const key of ['AUTH_TOKEN_SECRET', 'PASSWORD_PEPPER'] as const) {
        const value = env[key];
        if (value && /(?:change-me|replace-with|dev-only)/i.test(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'must not use a development placeholder in production',
          });
        }
      }
    }

    if ((env.AI_PROVIDER_BASE_URL && !env.AI_PROVIDER_API_KEY && !env.DEEPSEEK_API_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_PROVIDER_API_KEY'],
        message: 'required when AI_PROVIDER_BASE_URL is configured',
      });
    }
  });

const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_API_URL: optionalTrimmedString,
  NEXT_PUBLIC_BASE_URL: optionalUrl,
  NEXT_PUBLIC_RUM_SAMPLE_RATE: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d+)?$/, 'must be a number between 0 and 1')
    .refine((value) => Number(value) >= 0 && Number(value) <= 1, {
      message: 'must be between 0 and 1',
    })
    .optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;

export class EnvironmentValidationError extends Error {
  constructor(scope: 'server' | 'client', issues: z.ZodIssue[]) {
    const details = issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    super(`Invalid ${scope} environment configuration:\n${details}`);
    this.name = 'EnvironmentValidationError';
  }
}

export function parseServerEnv(raw: RawEnv): ServerEnv {
  const result = serverEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new EnvironmentValidationError('server', result.error.issues);
  }
  return result.data;
}

export function parseClientEnv(raw: RawEnv): ClientEnv {
  const result = clientEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new EnvironmentValidationError('client', result.error.issues);
  }
  return result.data;
}

let cachedServerEnv: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  cachedServerEnv ??= parseServerEnv(process.env);
  return cachedServerEnv;
}

export function validateServerEnv(): void {
  getServerEnv();
}

export function getClientEnv(): ClientEnv {
  return parseClientEnv({
    NEXT_PUBLIC_APP_API_URL: process.env.NEXT_PUBLIC_APP_API_URL,
    NEXT_PUBLIC_BASE_URL: process.env.NEXT_PUBLIC_BASE_URL,
    NEXT_PUBLIC_RUM_SAMPLE_RATE: process.env.NEXT_PUBLIC_RUM_SAMPLE_RATE,
  });
}