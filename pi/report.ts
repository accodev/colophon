// The line's text, the tiers and the command's answers: pure, so node --test runs them without the Pi host.
// colophon:shared:start. claude/register.tsx and pi/report.ts hold this block byte for byte; pi/tests.ts checks it.
const TABLE_MAX = 50

export const FIGURES = ['time', 'out', 'tps'] as const
export type Figure = (typeof FIGURES)[number]

// A main turn, or a subagent run: the sum of that subagent's turns, numbered with the main turn it ran in.
export type Run = { turn: number; output: number; ms: number; agent?: boolean; isAborted?: boolean }

export type Settings = { figures: Figure[]; subagents: boolean; minSeconds: number }

const BIG_UNITS = [
  ['Q', 1e15, 999_995e9],
  ['T', 1e12, 999_995e6],
  ['B', 1e9, 999_995e3],
  ['M', 1e6, 999_500],
] as const

// One decimal under 10k, where whole thousands would round 1.5k to 2k. 9,950 rounds up to 10k, so
// whole thousands start there; Math.round on hundreds, since toFixed rounds 9.95 down.
export function human(n: number): string {
  for (const [suffix, size, cut] of BIG_UNITS) {
    if (n >= cut) return `${(n / size).toFixed(2).replace(/\.?0+$/, '')}${suffix}`
  }
  if (n >= 9_950) return `${Math.round(n / 1_000)}k`
  if (n >= 1_000) return `${Math.round(n / 100) / 10}k`
  return String(n)
}

// 2 units, as humanize-duration and pretty-ms default to.
const DURATION_UNITS = [
  ['days', 86_400_000, 'd'],
  ['hours', 3_600_000, 'h'],
  ['minutes', 60_000, 'm'],
  ['seconds', 1_000, 's'],
] as const

function roundTo(ms: number): { left: number; first: number } {
  const largest = DURATION_UNITS.findIndex(([, size]) => ms >= size)
  const first = largest === -1 ? DURATION_UNITS.length - 1 : largest // under 1 second falls to seconds
  const step = DURATION_UNITS[Math.min(first + 1, DURATION_UNITS.length - 1)]![1]
  return { left: Math.round(Math.max(0, ms) / step) * step, first }
}

// Spelled out rather than Intl.DurationFormat, so the line reads the same in every locale and runtime.
// The units are chosen again after rounding: 59.6 s is 1m, not 60s.
export function duration(ms: number): string {
  let { left, first } = roundTo(ms)
  const again = roundTo(left)
  if (again.first < first) ({ left, first } = again)
  if (left === 0) return '0s'
  const parts: string[] = []
  for (const [, size, short] of DURATION_UNITS.slice(first, first + 2)) {
    const n = Math.floor(left / size)
    left -= n * size
    if (n) parts.push(`${n}${short}`)
  }
  return parts.join(' ')
}

export const rate = (output: number, ms: number): number => (ms > 0 ? Math.round(output / (ms / 1000)) : 0) // a zero-length turn divides by nothing

function figureText(figure: Figure, output: number, ms: number): string {
  if (figure === 'time') return duration(ms)
  if (figure === 'out') return `${human(output)} out`
  return `${rate(output, ms)} tps`
}

// Unknown words drop out; nothing left means the default.
export function readFigures(value: unknown): Figure[] {
  const words = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[\s,]+/)
  const picked = [...new Set(words.map(w => w.trim().toLowerCase()))].filter((w): w is Figure => (FIGURES as readonly string[]).includes(w))
  return picked.length ? picked : [...FIGURES]
}

export function reportText(label: string, output: number, ms: number, figures: readonly Figure[] = FIGURES): string {
  return `${label}: ${figures.map(f => figureText(f, output, ms)).join(' · ')}`
}

// Tiers until the line fits: all of it, then without the time, then the one figure a reader cannot
// do without, the rate (or the last chosen figure when the rate is not chosen).
export function reportLine(label: string, output: number, ms: number, width: number | undefined, figures: readonly Figure[] = FIGURES): string {
  const full = reportText(label, output, ms, figures)
  if (width === undefined || width >= full.length) return full
  const untimed = figures.filter(f => f !== 'time')
  if (untimed.length && untimed.length < figures.length) {
    const shorter = reportText(label, output, ms, untimed)
    if (width >= shorter.length) return shorter
  }
  return figureText(figures.includes('tps') ? 'tps' : figures[figures.length - 1]!, output, ms)
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// Fastest and slowest leave out aborted turns and those under minSeconds: a short or cut turn's rate is noise.
export function summary(runs: readonly Run[], minSeconds = 0): string {
  const turns = runs.filter(r => !r.agent)
  if (!turns.length) return 'No turns yet.'
  const out = turns.reduce((n, r) => n + r.output, 0)
  const ms = turns.reduce((n, r) => n + r.ms, 0)
  const ranked = turns.filter(r => !r.isAborted && r.ms >= minSeconds * 1000)
  let rates = `average ${rate(out, ms)} tps`
  if (ranked.length) {
    let fastest = ranked[0]!
    let slowest = ranked[0]!
    for (const r of ranked) {
      if (rate(r.output, r.ms) > rate(fastest.output, fastest.ms)) fastest = r
      if (rate(r.output, r.ms) < rate(slowest.output, slowest.ms)) slowest = r
    }
    rates += ` · fastest ${rate(fastest.output, fastest.ms)} tps (turn ${fastest.turn}) · slowest ${rate(slowest.output, slowest.ms)} tps (turn ${slowest.turn})`
  }
  const lines = [`${plural(turns.length, 'turn')} · ${duration(ms)} · ${human(out)} out`, rates]
  const agents = runs.filter(r => r.agent)
  if (agents.length) {
    const agentMs = agents.reduce((n, r) => n + r.ms, 0)
    const agentOut = agents.reduce((n, r) => n + r.output, 0)
    lines.push(`subagents: ${plural(agents.length, 'run')} · ${duration(agentMs)} · ${human(agentOut)} out`)
  }
  return lines.join('\n')
}

// The last `count` main turns, each subagent run on its own row after the turn it ran in.
export function table(runs: readonly Run[], count: number): string {
  const turns = runs.filter(r => !r.agent).slice(-count)
  if (!turns.length) return 'No turns yet.'
  const from = turns[0]!.turn
  const shown = runs.filter(r => r.turn >= from).sort((a, b) => a.turn - b.turn || Number(!!a.agent) - Number(!!b.agent))
  const rows = [['turn', 'time', 'out', 'rate'], ...shown.map(r => [String(r.turn), duration(r.ms), human(r.output), `${rate(r.output, r.ms)} tps`])]
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map(row => row[i]!.length)))
  return rows.map((row, i) => {
    const cells = row.map((cell, j) => cell.padStart(widths[j]!)).join('  ')
    return i > 0 && shown[i - 1]!.agent ? `${cells}  agent` : cells
  }).join('\n')
}

// One command for both agents: the same words and the same answers.
export const COMMAND_DESCRIPTION = 'The session so far; N the last N turns, off and on hide and show the line'
export const COMMAND_HINT = '[N|off|on]'
export const COMMAND_USAGE = 'Usage: /colophon shows the session, /colophon 5 the last 5 turns, /colophon off and /colophon on hide and show the line.'
export const OFF_TEXT = 'colophon off for this session. /colophon on shows it again.'
export const ON_TEXT = 'colophon on.'

export function answer(args: string, runs: readonly Run[], minSeconds = 0): { text: string; isOff?: boolean } {
  const word = args.trim().toLowerCase()
  if (word === '') return { text: summary(runs, minSeconds) }
  if (word === 'off') return { text: OFF_TEXT, isOff: true }
  if (word === 'on') return { text: ON_TEXT, isOff: false }
  if (/^\d+$/.test(word) && Number(word) >= 1) return { text: table(runs, Math.min(TABLE_MAX, Number(word))) }
  return { text: COMMAND_USAGE }
}
// colophon:shared:end

// The `colophon` key of Pi's settings. subagents is read for parity and changes nothing: Pi shows
// extensions no subagent turns.
export function readSettings(value: unknown): Settings {
  const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const seconds = Number(o.minSeconds ?? 5)
  return {
    figures: readFigures(o.figures),
    subagents: o.subagents !== false,
    minSeconds: Number.isFinite(seconds) ? Math.max(0, seconds) : 5,
  }
}
