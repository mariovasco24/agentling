'use strict';

// A review can stay open long after the command that requested it has exited.
const states = new Map([
  ['run.started', 'thinking'],
  ['agent.tool_call', 'working'],
  ['agent.tool_result', 'thinking'],
  ['runner.queued', 'working'],
  ['runner.running', 'working'],
  ['runner.review', 'attention'],
  ['runner.succeeded', 'idle'],
  ['runner.failed', 'idle'],
  ['runner.abandoned', 'idle'],
  ['runner.rejected', 'idle'],
  ['runner.cancelled', 'idle'],
  ['run.completed', null],
  ['run.failed', null],
  ['run.cancelled', null],
  ['end', null],
]);

module.exports = {
  id: 'hexagon',
  name: 'Hexagon',
  translate(event, payload = {}) {
    const session = payload.session_id;
    if (!session) return {};
    return { session, state: states.get(event) };
  },
};
