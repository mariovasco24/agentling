'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { handle } = require('../bin/agentling-hook');
const { getAdapter } = require('../src/adapters');
const { watchHexagon } = require('../scripts/watch-hexagon');

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentling-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('unrecognized events and missing IDs never overwrite another run', (t) => {
  const dir = tmp(t);
  handle('hexagon', 'runner.review', { session_id: 'a' }, dir);
  handle('hexagon', 'custom', { session_id: 'a' }, dir);
  handle('hexagon', 'runner.running', {}, dir);
  handle('hexagon', 'agent.tool_call', { session_id: 'b' }, dir);
  handle('hexagon', 'run.completed', { session_id: 'b' }, dir);
  assert.deepEqual(fs.readdirSync(dir), ['hexagon__a']);
  assert.equal(fs.readFileSync(path.join(dir, 'hexagon__a'), 'utf8'), 'attention');
  for (const name of ['run.failed', 'run.cancelled', 'run.completed']) {
    assert.equal(getAdapter('hexagon').translate(name, { session_id: 'a' }).state, null);
  }
});

test('past reviews stay quiet, live reviews request attention and disconnect clears it', async (t) => {
  const dir = tmp(t);
  const read = () => fs.readFileSync(path.join(dir, 'hexagon__a'), 'utf8');
  const client = {
    externalRun: async () => ({ id: 'a', state: 'running', last_id: '3' }),
    async *streamExternalRun(id, after) {
      assert.deepEqual([id, after], ['a', '0']);
      yield { id: '1', type: 'runner.review' };
      assert.deepEqual(fs.readdirSync(dir), []);
      yield { id: '2', type: 'runner.running' };
      yield { id: '3', type: 'custom' };
      assert.equal(read(), 'working');
      yield { id: '4', type: 'runner.review', data: { diff: 'private' } };
      assert.equal(read(), 'attention');
      throw new Error('disconnected');
    },
  };
  await assert.rejects(watchHexagon(client, 'a', { dir }), /disconnected/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a finished run clears a stale review without replaying the stream', async (t) => {
  const dir = tmp(t);
  handle('hexagon', 'runner.review', { session_id: 'a' }, dir);
  const client = { externalRun: async () => ({ id: 'a', state: 'completed' }) };
  await watchHexagon(client, 'a', { dir });
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a gap cannot leave the pet waiting on an old review', async (t) => {
  const dir = tmp(t);
  const client = {
    externalRun: async () => ({ id: 'a', state: 'running', last_id: '1' }),
    async *streamExternalRun() {
      yield { id: '1', type: 'runner.review' };
      yield { id: '2', type: 'end' };
      assert.equal(fs.readFileSync(path.join(dir, 'hexagon__a'), 'utf8'), 'attention');
      yield { id: '4', type: 'runner.running' };
    },
  };
  await assert.rejects(watchHexagon(client, 'a', { dir }), /Incomplete/);
  assert.deepEqual(fs.readdirSync(dir), []);
});
