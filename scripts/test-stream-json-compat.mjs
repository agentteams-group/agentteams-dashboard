import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { Client as Minio } from 'minio';
import jsonLineParser from 'stream-json/jsonl/Parser.js';

test('MinIO keeps its JSONL parser contract on the secure stream-json line', async () => {
  assert.equal(typeof Minio, 'function');
  assert.equal(typeof jsonLineParser.make, 'function');

  const rows = [];
  const parser = jsonLineParser.make();
  parser.on('data', row => rows.push(row));
  const finished = new Promise((resolve, reject) => {
    parser.on('end', resolve);
    parser.on('error', reject);
  });
  Readable.from(['{"Records":[]}\n', '{"Records":[{"eventName":"s3:ObjectCreated:Put"}]}\n'])
    .pipe(parser);
  await finished;

  assert.deepEqual(rows, [
    { key: 0, value: { Records: [] } },
    { key: 1, value: { Records: [{ eventName: 's3:ObjectCreated:Put' }] } },
  ]);
});
