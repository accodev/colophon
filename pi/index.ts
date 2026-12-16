import type { AssistantMessage } from '@earendil-works/pi-ai'
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { truncateToWidth } from '@earendil-works/pi-tui'
import { answer, COMMAND_DESCRIPTION, type Figure, readSettings, reportLine, type Run, type Settings } from './report.ts'

const RECORDS_MAX = 500
const ENTRY = 'colophon-turn'
// hairline 2.x wrote its turn report as this entry, { output, ms }; hairline 3.0.0 draws it no more.
const HAIRLINE_ENTRY = 'hairline-turn-report'

// A Pi turn is one model request; a Claude Code turn is the whole prompt. So colophon's turn on Pi is
// one prompt: from the first agent_start to agent_settled, the output summed over every turn_end.
// Pi's subagents run as separate sessions, and no host API marks a subagent's turn from here, so
// colophon draws the Turn line alone on Pi.
export default function colophon(pi: ExtensionAPI): void {
  let settings: Settings = readSettings(undefined)
  let runs: Run[] = []
  let turns = 0
  let isOff = false
  let prompt: { at: number; output: number } | null = null
  let reportedTurn = -1

  // getSettings() returns a copy of the settings Pi loaded at startup or the last /reload, so an
  // edit applies after /reload.
  const read = () => { settings = readSettings((pi.getSettings() as Record<string, unknown>).colophon) }

  pi.registerCommand('colophon', {
    description: COMMAND_DESCRIPTION,
    getArgumentCompletions: prefix => ['off', 'on'].filter(word => word.startsWith(prefix)).map(word => ({ value: word, label: word })),
    handler: async (args, c) => {
      read()
      const result = answer(args, runs, settings.minSeconds)
      if (result.isOff !== undefined) isOff = result.isOff
      c.ui.notify(result.text, 'info')
    },
  })

  pi.on('session_start', async () => {
    read()
    runs = []
    turns = 0
    isOff = false
    prompt = null
    reportedTurn = -1
  })

  // agent_start fires again for a retry or a continuation of the same prompt, which keeps its start.
  pi.on('agent_start', async () => {
    prompt ??= { at: Date.now(), output: 0 }
    reportedTurn = -1 // Pi resets the turn index on every agent run
  })

  pi.on('turn_end', async (e) => {
    if (!prompt || e.turnIndex <= reportedTurn) return // one sum per turn
    reportedTurn = e.turnIndex
    const u = e.message.role === 'assistant' ? (e.message as AssistantMessage).usage : undefined
    if (u) prompt.output += u.output
  })

  // Pi docs, extensions.md: "agent_end is therefore not a final-idle signal; use agent_settled for
  // that." agent_end repeats on a retry or a queued follow-up; agent_settled comes once.
  pi.on('agent_settled', async (e) => {
    if (!prompt) return
    const { at, output } = prompt
    prompt = null
    const ms = Date.now() - at
    turns += 1
    runs.push({ turn: turns, output, ms, isAborted: e.aborted || undefined })
    if (runs.length > RECORDS_MAX) runs.splice(0, runs.length - RECORDS_MAX)
    read()
    if (isOff || ms < settings.minSeconds * 1000) return
    pi.appendEntry(ENTRY, { output, ms, figures: settings.figures })
  })

  // The tiers shrink the line; truncateToWidth is the last resort, since a line wider than the
  // terminal crashes Pi's renderer.
  const turnLine = (output: number, ms: number, figures: readonly Figure[], width: number, fg: (color: string, text: string) => string) =>
    [truncateToWidth(fg('dim', reportLine('Turn', output, ms, width, figures)), width)]

  // The entry keeps its figures, so a redraw shows what the turn showed.
  pi.registerEntryRenderer(ENTRY, (entry, _options, theme) => {
    const data = entry.data as { output: number; ms: number; figures?: Figure[] }
    return {
      render: (width: number) => turnLine(data.output, data.ms, data.figures ?? settings.figures, width, (c, t) => theme.fg(c as never, t)),
      invalidate: () => {},
    }
  })

  // Old sessions keep hairline 2.x's reports: they draw as colophon's line, with today's settings,
  // and stay out of /colophon, which counts this run's turns.
  pi.registerEntryRenderer(HAIRLINE_ENTRY, (entry, _options, theme) => {
    const data = entry.data as { output: number; ms: number }
    return {
      render: (width: number) => data.ms < settings.minSeconds * 1000 ? [] : turnLine(data.output, data.ms, settings.figures, width, (c, t) => theme.fg(c as never, t)),
      invalidate: () => {},
    }
  })
}
