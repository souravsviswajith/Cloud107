import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { nodesRouter } from '../../src/server/routes/v1/nodes';
import { workloadsRouter } from '../../src/server/routes/v1/workloads';
import billingRouter from '../../src/server/routes/v1/billing';
import { requestContextMiddleware } from '../../src/server/middleware/context';

describe('node ownership security boundary', () => {
  let server: Server;
  let baseUrl: string;

  beforeEach(async () => {
    const app = express();
    app.use(requestContextMiddleware);
    app.use(express.json());
    app.use('/nodes', nodesRouter);
    app.use('/workloads', workloadsRouter);
    app.use('/billing', billingRouter);

    server = await new Promise<Server>((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('disables global node inventory and registration', async () => {
    const list = await fetch(`${baseUrl}/nodes`);
    const register = await fetch(`${baseUrl}/nodes/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nodeId: 'attacker-controlled-node' }),
    });

    expect(list.status).toBe(501);
    expect(register.status).toBe(501);
    expect((await list.json()).error.code).toBe('NODE_OWNERSHIP_NOT_IMPLEMENTED');
  });

  it('disables tenant-unsafe billing queries', async () => {
    const response = await fetch(`${baseUrl}/billing?nodeId=unowned-node`);
    expect(response.status).toBe(501);
  });

  it('disables node-targeted deployment, inspection, and log retrieval', async () => {
    const deploy = await fetch(`${baseUrl}/workloads/deploy`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nodeId: 'unowned-node', workloadId: 'unowned-workload' }),
    });
    const inspect = await fetch(`${baseUrl}/workloads/unowned-node/unowned-workload`);
    const logs = await fetch(`${baseUrl}/workloads/unowned-node/unowned-workload/logs`);

    expect(deploy.status).toBe(501);
    expect(inspect.status).toBe(501);
    expect(logs.status).toBe(501);
  });
});
