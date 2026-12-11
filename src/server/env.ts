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
    C107_AUTH_SECRET: z.string().optional(),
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
  });

export function validateEnv(input: NodeJS.ProcessEnv = process.env) {
  return envSchema.safeParse(input);
}

const _env = validateEnv(process.env);

if (!_env.success) {
  console.warn(
    '⚠️ Invalid environment variables. Some features may not work:',
    _env.error.format(),
  );
}

export const env = _env.success ? _env.data : process.env;
