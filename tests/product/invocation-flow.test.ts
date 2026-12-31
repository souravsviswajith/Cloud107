import express from 'express';
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createCapabilitiesRouter } from '../../src/server/routes/v1/capabilities';

describe('107 Product: capability invocation security boundary', () => {
  let server: Server;
  let baseUrl: string;

  afterEach(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it('fails closed while service authentication and node ownership are incomplete', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1/107/capabilities', createCapabilitiesRouter());

    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not expose an address');
    baseUrl = `http://127.0.0.1:${address.port}`;

    const response = await fetch(
      `${baseUrl}/api/v1/107/capabilities/Display%2FGameRuntime/invoke`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ arguments: { maxPlayers: 8, mode: 'lan' } }),
      },
    );

    expect(response.status).toBe(501);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.error.code).toBe(501);
    expect(body.error.message).toContain('service authentication');
  });
});
