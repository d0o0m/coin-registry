import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ids from '../public/lib/ids.js';

test('formats with zero padding per prefix', () => {
  assert.equal(Ids.formatId('PB', 1), 'PB-001');
  assert.equal(Ids.formatId('ITM', 42), 'ITM-00042');
  assert.equal(Ids.formatId('SH', 7), 'SH-07');
  assert.equal(Ids.formatId('PH', 123), 'PH-000123');
  assert.equal(Ids.formatId('VAL', 1), 'VAL-000001');
});

test('widens past the width instead of wrapping or cutting', () => {
  assert.equal(Ids.formatId('PB', 999), 'PB-999');
  assert.equal(Ids.isWidened('PB', 999), false);
  assert.equal(Ids.formatId('PB', 1000), 'PB-1000');
  assert.equal(Ids.isWidened('PB', 1000), true);
  assert.equal(Ids.formatId('AL', 123), 'AL-123');
});

test('rejects unknown prefixes and bad numbers', () => {
  assert.throws(() => Ids.formatId('XX', 1));
  assert.throws(() => Ids.formatId('PB', 0));
  assert.throws(() => Ids.formatId('PB', 1.5));
  assert.throws(() => Ids.formatId('PB', -3));
});

test('parses IDs, including widened ones, and refuses look-alikes', () => {
  assert.deepEqual(Ids.parseId('PB-014'), { prefix: 'PB', number: 14 });
  assert.deepEqual(Ids.parseId(' pb-1000 '), { prefix: 'PB', number: 1000 });
  assert.equal(Ids.parseId('PB-14'), null); // too short to be one we issued
  assert.equal(Ids.parseId('ZZ-001'), null);
  assert.equal(Ids.parseId('PB-000'), null);
  assert.equal(Ids.parseId('PB001'), null);
});

test('every container type has a prefix', () => {
  for (const [type, prefix] of Object.entries(Ids.CONTAINER_PREFIX)) {
    assert.equal(Ids.prefixForContainerType(type), prefix);
    assert.ok(Ids.isPrefix(prefix));
  }
  assert.equal(Ids.prefixForContainerType('Bucket'), null);
});
