import express, { type NextFunction, type Request, type Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const app = express();
app.use(express.json({ limit: '256kb', strict: true }));

const port = Number.parseInt(process.env.PORT ?? '3000', 10);
const bindHost = process.env.BIND_HOST ?? '127.0.0.1';
const workDir = path.resolve(process.env.WORK_DIR ?? '/tmp/cloud107-ref');
const databaseUrl = process.env.DATABASE_URL;
const sharedToken = process.env.REFERENCE_WORKLOAD_TOKEN;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
if (!sharedToken || Buffer.byteLength(sharedToken, 'utf8') < 32) {
  throw new Error('REFERENCE_WORKLOAD_TOKEN must contain at least 32 UTF-8 bytes.');
}

const pool = new Pool({
  connectionString: databaseUrl,
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30_000,
});

function requireWorkloadToken(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const supplied = Buffer.from(header.slice(7), 'utf8');
  const expected = Buffer.from(sharedToken!, 'utf8');
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

function resolveJobFile(root: string, jobId: string, suffix: 'input' | 'output'): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(jobId)) {
    throw new Error('Invalid job identifier.');
  }
  const target = path.resolve(root, jobId + '.' + suffix);
  const relative = path.relative(root, target);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Job path escapes the configured work directory.');
  }
  return target;
}

app.post('/process', requireWorkloadToken, async (req, res) => {
  try {
    const { jobId, values } = req.body as { jobId?: unknown; values?: unknown };
    if (
      typeof jobId !== 'string' ||
      !Array.isArray(values) ||
      values.length === 0 ||
      values.length > 10_000 ||
      !values.every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      return res.status(400).json({ error: 'Invalid input. Provide a safe job ID and 1-10000 finite numbers.' });
    }

    await mkdir(workDir, { recursive: true });
    const realWorkDir = await realpath(workDir);
    const inputPath = resolveJobFile(realWorkDir, jobId, 'input');
    const outputPath = resolveJobFile(realWorkDir, jobId, 'output');

    const numericValues = values as number[];
    const sum = numericValues.reduce((total, value) => total + value, 0);
    if (!Number.isFinite(sum)) {
      return res.status(400).json({ error: 'Input values exceed the supported numeric range.' });
    }
    const count = numericValues.length;
    const mean = sum / count;
    const result = { jobId, count, sum, mean };

    await writeFile(inputPath, JSON.stringify(numericValues), { flag: 'wx', mode: 0o600 });
    await writeFile(outputPath, JSON.stringify(result), { flag: 'wx', mode: 0o600 });

    await pool.query(
      'INSERT INTO executions (job_id, input_count, sum, mean) VALUES ($1, $2, $3, $4)',
      [jobId, count, sum, mean],
    );

    return res.json({ result });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'EEXIST') return res.status(409).json({ error: 'Job identifier already exists.' });
    console.error('Reference workload processing failed:', error);
    return res.status(500).json({ error: 'Reference workload processing failed.' });
  }
});

const server = app.listen(port, bindHost, () => {
  console.log('Reference service listening on ' + bindHost + ':' + port);
});

const shutdown = async () => {
  server.close();
  await pool.end();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
