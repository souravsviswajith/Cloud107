import { z } from 'zod';

const safeSegment = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export const artifactReferenceSchema = z.object({
  id: z.string().regex(safeSegment, 'Invalid artifact identifier'),
  version: z.string().regex(safeSegment, 'Invalid artifact version'),
  hash: z.string().regex(/^sha256:[0-9a-fA-F]{64}$/),
  signature: z.string().min(1).max(1024).optional(),
  path: z
    .string()
    .min(1)
    .max(512)
    .refine(
      (value) =>
        !value.startsWith('/') &&
        !value.startsWith('\\\\') &&
        !/^[A-Za-z]:/.test(value) &&
        !value.includes('\\\\') &&
        value.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..'),
      'Artifact path must be a normalized relative path',
    ),
}).strict();

export type ArtifactReference = z.infer<typeof artifactReferenceSchema>;
