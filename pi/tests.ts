// Not named *.test.ts: `claude plugin test` would run it with the Claude Code test kit.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui'
import colophon from './index.ts'
import { answer, COMMAND_USAGE, duration, human, OFF_TEXT, ON_TEXT, readFigures, readSettings, reportLine, reportText, type Run, summary, table } from './report.ts'

test('the turn line names the time, the output tokens and the rate', () => {
  assert.equal(reportText('Turn', 2_000, 23_256), 'Turn: 23s · 2k out · 86 tps')
  assert.equal(reportText('Turn', 0, 0), 'Turn: 0s · 0 out · 0 tps') // a zero-length turn divides by nothing
  assert.equal(reportText('Agent', 1_500, 65_000), 'Agent: 1m 5s · 1.5k out · 23 tps')
})

test('human keeps one decimal under 10k, whole thousands from there', () => {
  assert.equal(human(999), '999')
  assert.equal(human(1_500), '1.5k')
  assert.equal(human(2_000), '2k')
  assert.equal(human(9_949), '9.9k')
  assert.equal(human(9_950), '10k')
  assert.equal(human(61_200), '61k')
})

test('duration picks its units after rounding', () => {
  assert.equal(duration(59_600), '1m')
  assert.equal(duration(3_599_600), '1h')
  assert.equal(duration(86_399_600), '1d')
  assert.equal(duration(65_000), '1m 5s')
})

test('the line shrinks by tiers: without the time, then the rate alone', () => {
  assert.equal(reportLine('Turn', 2_000, 23_256, 100), 'Turn: 23s · 2k out · 86 tps')
  assert.equal(reportLine('Turn', 2_000, 23_256, 22), 'Turn: 2k out · 86 tps')
  assert.equal(reportLine('Turn', 2_000, 23_256, 8), '86 tps')
})

test('figures pick and order what the line shows, and the tiers follow them', () => {
  assert.deepEqual(readFigures('tps, Out,bogus'), ['tps', 'out'])
  assert.deepEqual(readFigures(['out', 'time']), ['out', 'time'])
  assert.deepEqual(readFigures(''), ['time', 'out', 'tps'])
  assert.deepEqual(readFigures('nothing known'), ['time', 'out', 'tps'])
  assert.equal(reportLine('Turn', 2_000, 23_256, 100, ['tps', 'time']), 'Turn: 86 tps · 23s')
  assert.equal(reportLine('Turn', 2_000, 23_256, 12, ['tps', 'time']), 'Turn: 86 tps')
  // Without tps, the last chosen figure survives.
  assert.equal(reportLine('Turn', 2_000, 23_256, 5, ['time', 'out']), '2k out')
  assert.equal(reportLine('Turn', 2_000, 23_256, 5, ['time']), '23s')
})

test('the colophon setting reads with defaults', () => {
  assert.deepEqual(readSettings(undefined), { figures: ['time', 'out', 'tps'], subagents: true, minSeconds: 5 })
  assert.deepEqual(readSettings({ figures: ['tps'], subagents: false, minSeconds: 0 }), { figures: ['tps'], subagents: false, minSeconds: 0 })
  assert.equal(readSettings({ minSeconds: 'x' }).minSeconds, 5)
})

const runs: Run[] = [
  { turn: 1, output: 2_000, ms: 23_256 },
  { turn: 2, output: 300, ms: 100_000 },
  { turn: 2, output: 1_500, ms: 65_000, agent: true },
  { turn: 3, output: 8_600, ms: 100_000 },
]

test('/colophon answers the session, the last turns, off, on and the usage', () => {
  assert.equal(answer('', []).text, 'No turns yet.')
  assert.equal(answer('  ', runs).text, [
    '3 turns · 3m 43s · 11k out',
    'average 49 tps · fastest 86 tps (turn 1) · slowest 3 tps (turn 2)',
    'subagents: 1 run · 1m 5s · 1.5k out',
  ].join('\n'))
  assert.equal(answer('2', runs).text, table(runs, 2))
  assert.equal(answer('99', runs).text, table(runs, 50))
  assert.deepEqual(answer('OFF', runs), { text: OFF_TEXT, isOff: true })
  assert.deepEqual(answer('on', runs), { text: ON_TEXT, isOff: false })
  for (const bad of ['0', '-1', '2.5', 'what']) assert.equal(answer(bad, runs).text, COMMAND_USAGE)
})

test('fastest and slowest leave out short and aborted turns, and go when none is left', () => {
  const mixed: Run[] = [{ turn: 1, output: 100, ms: 1_000 }, { turn: 2, output: 4_000, ms: 50_000, isAborted: true }, { turn: 3, output: 2_000, ms: 23_256 }]
  assert.match(summary(mixed, 5), /fastest 86 tps \(turn 3\) · slowest 86 tps \(turn 3\)$/m)
  assert.equal(summary(mixed.slice(0, 2), 5).split('\n')[1], 'average 80 tps')
})

test('the table right-aligns its columns and marks subagent rows', () => {
  assert.equal(table(runs, 2), [
    'turn    time   out    rate',
    '   2  1m 40s   300   3 tps',
    '   2   1m 5s  1.5k  23 tps  agent',
    '   3  1m 40s  8.6k  86 tps',
  ].join('\n'))
  assert.equal(table(runs.slice(0, 1), 5).split('\n').length, 2)
  assert.equal(summary(runs.slice(0, 1)).split('\n').length, 2) // no subagent line without subagents
})

test('claude/register.tsx and pi/report.ts share their block byte for byte', () => {
  const block = (file: string) => {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8')
    const from = text.indexOf('// colophon:shared:start')
    const to = text.indexOf('// colophon:shared:end')
    assert.ok(from >= 0 && to > from, file)
    return text.slice(from, to)
  }
  assert.equal(block('../claude/register.tsx'), block('./report.ts'))
})

const plain = (line: string) => line.replace(/\x1b\[2m/g, '<dim>').replace(/\x1b\[[0-9;]*m/g, '')

function host(setting: Record<string, unknown> = { minSeconds: 0 }) {
  const handlers = new Map<string, (e: unknown, c: unknown) => Promise<unknown>>()
  const commands = new Map<string, { handler: (args: string, c: unknown) => Promise<void> }>()
  const appended: { customType: string; data?: unknown }[] = []
  const renderers = new Map<string, (entry: unknown, options: unknown, theme: unknown) => { render(width: number): readonly string[] }>()
  const state = { setting }
  const pi = {
    on: (name: string, fn: (e: unknown, c: unknown) => Promise<unknown>) => handlers.set(name, fn),
    registerCommand: (name: string, options: { handler: (args: string, c: unknown) => Promise<void> }) => commands.set(name, options),
    appendEntry: (customType: string, data?: unknown) => { appended.push({ customType, data }) },
    registerEntryRenderer: (customType: string, renderer: (entry: unknown, options: unknown, theme: unknown) => { render(width: number): readonly string[] }) => { renderers.set(customType, renderer) },
    getSettings: () => ({ colophon: state.setting }),
  }
  colophon(pi as never)
  const notices: string[] = []
  const ctx = { ui: { notify: (text: string) => { notices.push(text) } } }
  const emit = async (name: string, e: unknown = {}) => handlers.get(name)?.(e, ctx)
  const command = async (args: string) => { await commands.get('colophon')!.handler(args, ctx); return notices.at(-1) }
  // Real SGR, so truncateToWidth measures the text alone; plain() turns the dim code into a <dim> mark.
  const theme = { fg: (color: string, text: string) => `\x1b[${color === 'dim' ? 2 : 0}m${text}\x1b[22m` }
  const drawn = (type: string, data: unknown, width: number) => renderers.get(type)!({ data }, { expanded: false }, theme).render(width)
  const draw = (type: string, data: unknown, width: number) => drawn(type, data, width).map(plain)
  return { state, appended, emit, command, draw, drawn }
}

const message = { role: 'assistant', usage: { output: 500 } }

// One prompt: several model requests (Pi turns) with tool rounds between them, then settled.
async function prompt(emit: (name: string, e?: unknown) => Promise<unknown>, requests = 3, aborted = false) {
  await emit('agent_start')
  for (let i = 0; i < requests; i++) {
    await emit('turn_start')
    await emit('turn_end', { type: 'turn_end', turnIndex: i, message })
    await emit('turn_end', { type: 'turn_end', turnIndex: i, message }) // a repeat counts once
  }
  await emit('agent_end')
  await emit('agent_settled', { type: 'agent_settled', aborted })
}

test('a prompt with several tool rounds is one turn and one line', async () => {
  const { appended, emit, command } = host()
  await emit('session_start', { reason: 'startup' })
  assert.equal(await command(''), 'No turns yet.')
  await prompt(emit)
  assert.deepEqual(appended.map(a => a.customType), ['colophon-turn'])
  assert.equal((appended[0]!.data as { output: number }).output, 1_500)
  assert.match((await command(''))!, /^1 turn · \d+s · 1\.5k out\naverage \d+ tps/)
  assert.doesNotMatch((await command(''))!, /subagents/) // Pi shows no subagents
  // A retry runs agent_start again inside the same prompt: still one turn.
  await emit('agent_start')
  await emit('turn_end', { type: 'turn_end', turnIndex: 0, message })
  await emit('agent_end')
  await emit('agent_start')
  await emit('turn_end', { type: 'turn_end', turnIndex: 0, message })
  await emit('agent_settled', { type: 'agent_settled', aborted: false })
  assert.equal(appended.length, 2)
  assert.equal((appended[1]!.data as { output: number }).output, 1_000)
  assert.match((await command(''))!, /^2 turns/)
})

test('the turn entry draws dim, by tiers, never wider than the terminal', async () => {
  const { draw, drawn } = host()
  assert.deepEqual(draw('colophon-turn', { output: 2_000, ms: 23_256 }, 100), ['<dim>Turn: 23s · 2k out · 86 tps'])
  assert.deepEqual(draw('colophon-turn', { output: 2_000, ms: 23_256 }, 22), ['<dim>Turn: 2k out · 86 tps'])
  assert.deepEqual(draw('colophon-turn', { output: 2_000, ms: 23_256, figures: ['tps'] }, 100), ['<dim>Turn: 86 tps'])
  for (const width of [0, 1, 3, 5]) assert.ok(visibleWidth(drawn('colophon-turn', { output: 2_000, ms: 23_256 }, width)[0]!) <= width)
})

test('off stops new lines, on brings them back, minSeconds and figures apply', async () => {
  const { state, appended, emit, command } = host()
  await emit('session_start', { reason: 'startup' })
  assert.equal(await command('off'), OFF_TEXT)
  await prompt(emit)
  assert.equal(appended.length, 0)
  assert.equal(await command(' ON '), ON_TEXT)
  assert.match((await command('5'))!, /^turn +time +out +rate\n +1 /)
  state.setting = { minSeconds: 60 }
  await prompt(emit)
  assert.equal(appended.length, 0)
  state.setting = { minSeconds: 0, figures: ['out'] }
  await prompt(emit)
  assert.deepEqual((appended[0]!.data as { figures: string[] }).figures, ['out'])
  assert.equal(await command('nope'), COMMAND_USAGE)
  // A new session starts the records afresh.
  await emit('session_start', { reason: 'new' })
  assert.equal(await command(''), 'No turns yet.')
})

test('an aborted prompt counts, but not for fastest and slowest', async () => {
  const { emit, command } = host()
  await emit('session_start', { reason: 'startup' })
  await prompt(emit, 1, true)
  assert.match((await command(''))!, /^1 turn .*\naverage \d+ tps$/)
})

test('hairline 2.x turn reports draw as colophon lines and do not count', async () => {
  const { state, emit, command, draw, drawn } = host({ minSeconds: 5, figures: ['tps', 'out'] })
  await emit('session_start', { reason: 'startup' })
  assert.deepEqual(draw('hairline-turn-report', { output: 2_000, ms: 23_256 }, 100), ['<dim>Turn: 86 tps · 2k out'])
  assert.deepEqual(draw('hairline-turn-report', { output: 2_000, ms: 4_000 }, 100), []) // under minSeconds
  for (const width of [0, 2, 4]) assert.ok(visibleWidth(drawn('hairline-turn-report', { output: 2_000, ms: 23_256 }, width)[0] ?? '') <= width)
  state.setting = { minSeconds: 0 }
  assert.equal(await command(''), 'No turns yet.')
})

// Random figures must neither throw nor give a line the transcript cannot draw.
test('human on random counts: a number and at most one suffix, one decimal under 10k', async () => {
  await fc.assert(fc.property(fc.nat(Number.MAX_SAFE_INTEGER), (n) => {
    const text = human(n)
    assert.match(text, /^\d+(\.\d{1,2})?[kMBTQ]?$/)
    if (n >= 1_000 && n < 9_950) assert.match(text, /^[1-9](\.[1-9])?k$/)
    if (n >= 9_950 && n < 999_500) assert.match(text, /^[1-9]\d{1,2}k$/)
  }))
})

test('duration on random spans: one or two units, each below its carry', async () => {
  const shape = /^(\d+d( ([1-9]|1\d|2[0-3])h)?|([1-9]|1\d|2[0-3])h( [1-5]?\dm)?|[1-5]?\dm( [1-5]?\ds)?|[1-5]?\ds)$/
  await fc.assert(fc.property(fc.integer({ min: -1e9, max: 1e12 }), (ms) => {
    const text = duration(ms)
    assert.match(text, shape)
    assert.doesNotMatch(text, /(^|\s)(60[sm]|24h|0[dhm])/)
  }))
})

test('reportLine on random figures and widths: the full line, or a tier that fits, or the rate', async () => {
  const figures = fc.uniqueArray(fc.constantFrom('time' as const, 'out' as const, 'tps' as const), { minLength: 1, maxLength: 3 })
  await fc.assert(fc.property(fc.nat(1e9), fc.nat(1e9), fc.nat(80), figures, (output, ms, width, chosen) => {
    const line = reportLine('Turn', output, ms, width, chosen)
    assert.ok(!line.includes('\n'))
    const last = chosen.includes('tps') ? `${ms > 0 ? Math.round(output / (ms / 1000)) : 0} tps` : null
    assert.ok(line.length <= width || (last ? line === last : !line.includes(' · ')), line)
    // The extension's last resort: truncateToWidth never leaves it wider than the terminal.
    assert.ok(visibleWidth(truncateToWidth(line, width)) <= width)
  }))
})

test('answer on random arguments: never throws, always some text', async () => {
  await fc.assert(fc.property(fc.string({ maxLength: 20 }), (args) => {
    assert.ok(answer(args, runs).text.length > 0)
  }))
})
