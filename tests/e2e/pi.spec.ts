// Drives a real Pi session with only the colophon extension, runs one prompt with two tool rounds and
// checks that it gives one turn line and counts as one turn in /colophon. A fake model (kit.ts) gives the reply through a custom provider, so no API key is needed.
// Run from the repo root after `npm ci` with `npm run e2e:pi`. Each screen is saved as text in
// tests/e2e/out/. Exit code 0 means every check passed.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { baseEnv, report, ROOT, scratch, sleep, startModel, Terminal } from './kit.ts'
import { checkTurnLine, REPLY_DELAY_MS, TURN_LINE } from './line.ts'

const ROWS = 40, COLS = 140

// Each tool round is a Pi turn of its own; colophon's turn is the whole prompt.
const model = await startModel({ COLOPHON_E2E_REPLY: 'The fake model answers in one line.' }, 'model-pi.log', REPLY_DELAY_MS, { name: 'read', input: { path: 'package.json' }, rounds: 2 })

// A fresh agent folder: the fake model as the only provider.
const agent = scratch('pi')
writeFileSync(join(agent, 'models.json'), JSON.stringify({
  providers: { fake: { baseUrl: model, api: 'anthropic-messages', apiKey: 'fake', models: [{ id: 'fake-model' }] } },
}))
writeFileSync(join(agent, 'settings.json'), JSON.stringify({ defaultProvider: 'fake', defaultModel: 'fake-model', tuiMode: 'fullscreen' }))
const env = { ...baseEnv(), PI_CODING_AGENT_DIR: agent }

// -ns and -nc: the user's own skills and AGENTS.md files stay out of the run and its screens.
const term = new Terminal(['pi', '-ne', '-ns', '-nc', '-e', join(ROOT, 'pi', 'index.ts'), '--no-session'], ROOT, env, ROWS, COLS, 'pi-')
const checks: Record<string, boolean> = {}

try {
  await sleep(8000)
  await term.send('COLOPHON_E2E_REPLY')
  await sleep(500)
  term.write('\r')
  checks['the reply arrives'] = await term.wait(t => t.includes('answers in one line'), 60, 'reply')
  await checkTurnLine(term, checks)
  checks['one turn line for the prompt'] = (term.text().match(new RegExp(TURN_LINE, 'g')) ?? []).length === 1
  await term.send('/colophon')
  await sleep(500)
  term.write('\r')
  checks['/colophon counts one turn'] = await term.wait(t => /\b1 turn · /.test(t), 15, 'command')
} finally {
  await term.stop()
}

report(checks)
