import { expect, test, type TestBody } from 'claude-code/testing'
import { COMMAND_USAGE, duration, human, OFF_TEXT, ON_TEXT, reportLine, reportText } from '../claude/register.tsx'

type Kit = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

const usage = (output: number) => ({ input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: output, model: 'claude-opus-5-5' })
const TURN = { word: 'Baked', durationMs: 23_256 }

test('the line names the time, the output tokens and the rate, and shrinks by tiers', () => {
  expect(reportText('Turn', 2_000, 23_256)).toBe('Turn: 23s · 2k out · 86 tps')
  expect(reportText('Agent', 1_500, 65_000)).toBe('Agent: 1m 5s · 1.5k out · 23 tps')
  expect(reportText('Turn', 0, 0)).toBe('Turn: 0s · 0 out · 0 tps') // a zero-length turn divides by nothing
  expect(reportLine('Turn', 2_000, 23_256, 22)).toBe('Turn: 2k out · 86 tps')
  expect(reportLine('Turn', 2_000, 23_256, 8)).toBe('86 tps')
  expect(reportLine('Turn', 2_000, 23_256, 5, ['time', 'out'])).toBe('2k out')
})

test('human keeps one decimal under 10k and duration carries after rounding', () => {
  expect(human(9_949)).toBe('9.9k')
  expect(human(9_950)).toBe('10k')
  expect(human(61_200)).toBe('61k')
  expect(duration(59_600)).toBe('1m')
  expect(duration(3_599_600)).toBe('1h')
  expect(duration(86_399_600)).toBe('1d')
})

// The hooks beneath the plugin answer each turn's usage, as the engine's do, and stand for the
// engine's drawing of the line the report sits under.
function engine(on: On) {
  on('turn.complete', ($, e) => ({ text: 'done', usage: usage(e.agentId ? 750 : 2_000) } as never))
  on('ui.render', () => ({ type: 'Text', props: {}, children: ['Baked for 23s'] }))
}

// The Agent tool itself does not run under the test: the hook beneath answers its record.
function agentTool(on: On) {
  on('tool.call', { tool: 'Agent' }, () => ({ result: { agentId: 'agent-1', content: [], totalToolUseCount: 0, totalDurationMs: 65_000, totalTokens: 1_600, usage: { input_tokens: 100, output_tokens: 1_500, cache_creation_input_tokens: null, cache_read_input_tokens: null, server_tool_use: null, service_tier: null, cache_creation: null } } } as never))
}

const turn = ($: Kit, durationMs = 23_256, turnId = 't1', agentId?: string) =>
  $.turn.complete({ answer: 'done', durationMs, isAborted: false, turnId, agentId, reason: 'answer' } as never)

const AGENT_CALL = 'toolu_agent'
const AGENT_RESULT = { tool: 'Agent', tool_use_id: AGENT_CALL, output: {}, isErrored: false }

// Two subagent turns, before the Agent call settles as the engine runs them: the line sums them.
async function agentRun($: Kit) {
  await turn($, 40_000, 'a1', 'agent-1')
  await turn($, 25_000, 'a2', 'agent-1')
  await $.tool.call({ tool: 'Agent', description: 'explore', prompt: 'go', tool_use_id: AGENT_CALL } as never)
}

async function lineAt($: Kit, props: object, columns = 100, surface: 'terminal' | 'desktop' = 'terminal', component: 'TurnDuration' | 'ToolResult' = 'TurnDuration') {
  const ui = await $.ui.mount({ plugin: 'colophon', component, requestId: component, surface, viewport: { columns, rows: 24 }, props } as never)
  const found = await ui.find({ type: 'Text', text: /^(Turn|Agent): |^\d+ tps$|^\S+ out$|^\d+[dhms]( \d+[hms])?$/ })
  await ui.unmount()
  return found
}

const run = async ($: Kit, args: string) => (await $.command.run({ command: 'colophon', args } as never)).text

test('the turn line is its own dim line under the turn line, shrinking to fit', async ($, on) => {
  engine(on)
  await turn($)
  const wide = await lineAt($, TURN)
  expect(wide?.text).toBe('Turn: 23s · 2k out · 86 tps')
  expect(wide?.props.dimColor).toBe(true)
  expect(wide?.props.wrap).toBe('truncate-end')
  expect((await lineAt($, TURN, 22))?.text).toBe('Turn: 2k out · 86 tps')
  expect((await lineAt($, TURN, 8))?.text).toBe('86 tps')
})

test('a subagent line sums its turns under its Agent result', async ($, on) => {
  engine(on)
  agentTool(on)
  await agentRun($)
  const line = await lineAt($, AGENT_RESULT, 80, 'terminal', 'ToolResult')
  expect(line?.text).toBe('Agent: 1m 5s · 1.5k out · 23 tps')
  expect(line?.props.dimColor).toBe(true)
  expect((await lineAt($, AGENT_RESULT, 8, 'terminal', 'ToolResult'))?.text).toBe('23 tps')
  // Other surfaces have theme keys: the subtle key, no dimColor.
  const desktop = await lineAt($, AGENT_RESULT, 80, 'desktop', 'ToolResult')
  expect(desktop?.props.color).toBe('subtle')
  expect(desktop?.props.dimColor).toBeUndefined()
  // Another tool's result gets no line.
  expect(await lineAt($, { ...AGENT_RESULT, tool: 'Bash' }, 80, 'terminal', 'ToolResult')).toBeUndefined()
})

test('an agent no Agent call started gets no line and does not count', async ($, on) => {
  engine(on)
  await turn($, 40_000, 'x1', 'teammate')
  await turn($)
  expect(await run($, '')).not.toContain('subagents')
})

test('subagents false draws no Agent line', { options: { subagents: false } }, async ($, on) => {
  engine(on)
  agentTool(on)
  await agentRun($)
  expect(await lineAt($, AGENT_RESULT, 80, 'terminal', 'ToolResult')).toBeUndefined()
})

test('minSeconds hides short turns', { options: { minSeconds: 30 } }, async ($, on) => {
  engine(on)
  await turn($)
  expect(await lineAt($, TURN)).toBeUndefined()
  await turn($, 31_000, 't2')
  expect((await lineAt($, { word: 'Baked', durationMs: 31_000 }))?.text).toBe('Turn: 31s · 2k out · 65 tps')
})

test('the default minSeconds hides a turn under 5 seconds', async ($, on) => {
  engine(on)
  await turn($, 4_000)
  expect(await lineAt($, { word: 'Baked', durationMs: 4_000 })).toBeUndefined()
})

test('minSeconds 0 shows every turn', { options: { minSeconds: 0 } }, async ($, on) => {
  engine(on)
  await turn($, 400)
  expect((await lineAt($, { word: 'Baked', durationMs: 400 }))?.text).toBe('Turn: 0s · 2k out · 5000 tps')
})

test('figures choose and order the line, and the tiers follow them', { options: { figures: 'tps, time, bogus' } }, async ($, on) => {
  engine(on)
  await turn($)
  expect((await lineAt($, TURN))?.text).toBe('Turn: 86 tps · 23s')
  expect((await lineAt($, TURN, 14))?.text).toBe('Turn: 86 tps')
  expect((await lineAt($, TURN, 8))?.text).toBe('86 tps')
})

test('/colophon answers the session, the last turns, off, on and the usage', async ($, on) => {
  engine(on)
  agentTool(on)
  expect(await run($, '')).toBe('No turns yet.')
  await turn($)
  await agentRun($)
  await turn($, 100_000, 't2')
  expect(await run($, '')).toBe([
    '2 turns · 2m 3s · 4k out',
    'average 32 tps · fastest 86 tps (turn 1) · slowest 20 tps (turn 2)',
    'subagents: 1 run · 1m 5s · 1.5k out',
  ].join('\n'))
  expect(await run($, ' 5 ')).toBe([
    'turn    time   out    rate',
    '   1     23s    2k  86 tps',
    '   2  1m 40s    2k  20 tps',
    '   2   1m 5s  1.5k  23 tps  agent',
  ].join('\n'))
  expect(await run($, '1')).toBe([
    'turn    time   out    rate',
    '   2  1m 40s    2k  20 tps',
    '   2   1m 5s  1.5k  23 tps  agent',
  ].join('\n'))
  expect(await run($, '500')).toBe(await run($, '50'))
  for (const bad of ['0', 'x', '1.5']) expect(await run($, bad)).toBe(COMMAND_USAGE)

  // off hides both lines for the session; on shows them again.
  expect(await run($, 'OFF')).toBe(OFF_TEXT)
  expect(await lineAt($, TURN)).toBeUndefined()
  expect(await lineAt($, AGENT_RESULT, 80, 'terminal', 'ToolResult')).toBeUndefined()
  expect(await run($, 'on')).toBe(ON_TEXT)
  expect((await lineAt($, TURN))?.text).toBe('Turn: 23s · 2k out · 86 tps')
})

test('fastest and slowest leave out short and aborted turns', async ($, on) => {
  engine(on)
  await turn($, 1_000)
  await $.turn.complete({ answer: '', durationMs: 50_000, isAborted: true, turnId: 't2', reason: 'answer' } as never)
  expect(await run($, '')).toBe('2 turns · 51s · 4k out\naverage 78 tps')
  await turn($, 23_256, 't3')
  expect(await run($, '')).toMatch(/fastest 86 tps \(turn 3\) · slowest 86 tps \(turn 3\)$/)
})

test('/clear ends the session: the records and off start afresh', async ($, on) => {
  engine(on)
  on('session.end', () => ({ sessionId: 's1' }) as never)
  await turn($)
  await run($, 'off')
  await $.session.end({ reason: 'clear', sessionId: 's1' } as never)
  expect(await run($, '')).toBe('No turns yet.')
  await turn($, 23_256, 't2')
  expect((await lineAt($, TURN))?.text).toBe('Turn: 23s · 2k out · 86 tps')
})
