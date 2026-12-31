'use strict';

// Run separately from the hook and Electron. Only the run ID and event name cross into the hook.
const { handle } = require('../bin/agentling-hook');
const { translate } = require('../src/adapters/hexagon');

async function watchHexagon(client, runId, { signal, dir } = {}) {
  const head = await client.externalRun(runId, signal);
  if (head.id !== runId) throw new Error('Unexpected Hexagon run');
  const payload = { session_id: runId };
  const publish = (name) => handle('hexagon', name, payload, dir);
  try {
    if (head.state !== 'running') return;
    // Fold history first. Replaying a past review must not trigger a new notification.
    let latest;
    let cursor = 0n;
    const boundary = BigInt(head.last_id);
    for await (const event of client.streamExternalRun(runId, '0', signal)) {
      if (event.type === 'stream.end') return;
      if (event.id !== String(++cursor)) throw new Error('Incomplete Hexagon history');
      // 'end' is local hook housekeeping, never a control event from an app.
      const state = event.type === 'end' ? undefined : translate(event.type, payload).state;
      if (state === null) return;
      if (state !== undefined) latest = event.type;
      if (cursor === boundary && latest) publish(latest);
      if (cursor > boundary && state !== undefined) publish(event.type);
    }
  } finally {
    // Unlike working, attention has no timeout.
    publish('end');
  }
}

async function main() {
  const id = process.argv[2];
  if (!id) {
    console.error('Usage: node scripts/watch-hexagon.js RUN_ID');
    process.exitCode = 1;
    return;
  }
  const { Hexagon } = await import('hexagon-agent-sdk');
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  process.once('SIGTERM', () => controller.abort());
  try {
    await watchHexagon(await Hexagon.local(), id, { signal: controller.signal });
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.code === 'ERR_MODULE_NOT_FOUND'
      ? 'Install the optional hexagon-agent-sdk to watch a run.'
      : 'Could not watch the run. Check the run ID and the local Hexagon connection.');
    process.exitCode = 1;
  });
}

module.exports = { watchHexagon };
