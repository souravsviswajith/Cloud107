import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    SQL_HOST: z.string().optional(),
    SQL_USER: z.string().optional(),
    SQL_PASSWORD: z.string().optional(),
    SQL_DB_NAME: z.string().optional(),
    FIREBASE_PROJECT_ID: z.string().trim().min(1).optional(),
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
