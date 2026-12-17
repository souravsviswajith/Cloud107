import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidBlueprintId,
  sanitizeBoundedString,
  validateWorkspaceProfileInput,
} from './firebaseValidation';

test('isValidBlueprintId accepts valid alphanumeric/dash/underscore IDs within 128 chars', () => {
  assert.equal(isValidBlueprintId('ws_prod-01'), true);
  assert.equal(isValidBlueprintId(''), false);
  assert.equal(isValidBlueprintId('../escape'), false);
  assert.equal(isValidBlueprintId('a'.repeat(129)), false);
});

test('validateWorkspaceProfileInput accepts valid profile input and trims strings', () => {
  const result = validateWorkspaceProfileInput({
    name: '  Prod Cluster 01  ',
    region: 'asia-south1',
    cpuCores: 8,
    memoryGb: 32,
    notes: '  Primary simulation node  ',
  });

  assert.deepEqual(result, {
    valid: true,
    value: {
      name: 'Prod Cluster 01',
      region: 'asia-south1',
      cpuCores: 8,
      memoryGb: 32,
      notes: 'Primary simulation node',
    },
  });
});

test('validateWorkspaceProfileInput rejects invalid name characters, oversized notes, and out-of-range CPU/RAM', () => {
  assert.equal(
    validateWorkspaceProfileInput({
      name: '',
      region: 'asia-south1',
      cpuCores: 4,
      memoryGb: 16,
      notes: '',
    }).valid,
    false,
  );

  assert.equal(
    validateWorkspaceProfileInput({
      name: '<script>alert(1)</script>',
      region: 'asia-south1',
      cpuCores: 4,
      memoryGb: 16,
      notes: '',
    }).valid,
    false,
  );

  assert.equal(
    validateWorkspaceProfileInput({
      name: 'Valid Name',
      region: 'asia-south1',
      cpuCores: 128,
      memoryGb: 16,
      notes: '',
    }).valid,
    false,
  );

  assert.equal(
    validateWorkspaceProfileInput({
      name: 'Valid Name',
      region: 'asia-south1',
      cpuCores: 4,
      memoryGb: 16,
      notes: 'n'.repeat(501),
    }).valid,
    false,
  );
});

test('sanitizeBoundedString trims and truncates to max length', () => {
  assert.equal(sanitizeBoundedString('  hello world  ', 5), 'hello');
});
