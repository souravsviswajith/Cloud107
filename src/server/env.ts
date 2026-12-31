import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config();

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    SQL_HOST: z.string().optional(),
    SQL_USER: z.string().optional(),
    SQL_PASSWORD: z.string().optional(),
    SQL_DB_NAME: z.string().optional(),
    FIREBASE_PROJECT_ID: optionalNonEmptyString,
    C107_ALLOWED_ORIGINS: optionalNonEmptyString,
    C107_PLANNER_SHARED_SECRET: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().min(32).optional(),
    ),
    C107_UPDATE_KEY_ID: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().min(1).max(128).optional(),
    ),
    C107_UPDATE_ED25519_PUBLIC_KEY: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().trim().regex(/^[A-Za-z0-9+/]+={0,2}$/).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    const sqlKeys = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'] as const;
    const provided = sqlKeys.filter((key) => Boolean(data[key]?.trim()));
    if (provided.length > 0 && provided.length < sqlKeys.length) {
      for (const key of sqlKeys) {
        if (!data[key]?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when database configuration is enabled`,
          });
        }
      }
    }

    if (Boolean(data.C107_UPDATE_KEY_ID) !== Boolean(data.C107_UPDATE_ED25519_PUBLIC_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['C107_UPDATE_ED25519_PUBLIC_KEY'],
        message: 'C107_UPDATE_KEY_ID and C107_UPDATE_ED25519_PUBLIC_KEY must be configured together',
      });
    }

    if (data.NODE_ENV === 'production' && !data.C107_PLANNER_SHARED_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['C107_PLANNER_SHARED_SECRET'],
        message: 'C107_PLANNER_SHARED_SECRET is required in production for authenticated planner requests',
      });
    }

    if (data.NODE_ENV === 'production' && !data.FIREBASE_PROJECT_ID) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['FIREBASE_PROJECT_ID'],
        message: 'FIREBASE_PROJECT_ID is required in production for Firebase ID token verification',
      });
    }
  });

export function validateEnv(input: NodeJS.ProcessEnv = process.env) {
  return envSchema.safeParse(input);
}

const parsedEnv = validateEnv(process.env);

if (!parsedEnv.success) {
  console.error('Invalid server environment configuration:', parsedEnv.error.format());
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Server environment validation failed');
  }
}

export const env = parsedEnv.success ? parsedEnv.data : process.env;
