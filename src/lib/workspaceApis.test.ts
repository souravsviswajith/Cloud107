import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRawEmailMessage,
  formatDriveQuery,
  formatSheetRange,
  getPickerOrigin,
  parseCsvGrid,
  parseGmailHeaders,
  stringifyCsvGrid,
} from './workspaceApis';

test('formatDriveQuery escapes quotes and backslashes cleanly', () => {
  assert.equal(formatDriveQuery(''), 'trashed = false');
  assert.equal(
    formatDriveQuery("Q2 'Report'\\v1"),
    "trashed = false and name contains 'Q2 \\'Report\\'\\\\v1'",
  );
});

test('formatSheetRange quotes sheet names containing spaces or apostrophes', () => {
  assert.equal(formatSheetRange("Bob's Metrics", 'A1:C10'), "'Bob''s Metrics'!A1:C10");
  assert.equal(formatSheetRange('Inventory', ''), "'Inventory'!A1:F20");
});

test('buildRawEmailMessage strips header injection newlines and base64url encodes', () => {
  const encoded = buildRawEmailMessage({
    to: 'user@example.com\r\nBcc: evil@attacker.com',
    subject: 'Status\nUpdate',
    body: 'Hello world',
  });
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const decoded = Buffer.from(padded, 'base64').toString('utf-8');
  assert.match(decoded, /^To: user@example\.com Bcc: evil@attacker\.com\r\n/);
  assert.match(decoded, /\r\nSubject: Status Update\r\n/);
  assert.match(decoded, /\r\n\r\nHello world$/);
});

test('parseGmailHeaders extracts subject, from, and date case-insensitively', () => {
  const parsed = parseGmailHeaders([
    { name: 'subject', value: 'Deploy Alert' },
    { name: 'From', value: 'ops@example.com' },
  ]);
  assert.deepEqual(parsed, {
    subject: 'Deploy Alert',
    from: 'ops@example.com',
    date: '',
  });
});

test('getPickerOrigin always uses the application origin, not an ancestor frame', () => {
  assert.equal(
    getPickerOrigin({
      origin: 'https://inner.example.com',
      ancestorOrigins: { length: 2, 0: 'https://mid.example.com', 1: 'https://attacker.example' },
    }),
    'https://inner.example.com',
  );
  assert.equal(getPickerOrigin({ origin: 'http://localhost:3000' }), 'http://localhost:3000');
  assert.throws(() => getPickerOrigin({ origin: 'javascript:alert(1)' }));
});

test('parseCsvGrid and stringifyCsvGrid roundtrip sheet cell grids', () => {
  const grid = parseCsvGrid('Name, Status\nNode-1, Healthy\nNode-2, Offline');
  assert.deepEqual(grid, [
    ['Name', 'Status'],
    ['Node-1', 'Healthy'],
    ['Node-2', 'Offline'],
  ]);
  assert.equal(stringifyCsvGrid(grid), 'Name, Status\nNode-1, Healthy\nNode-2, Offline');
});
