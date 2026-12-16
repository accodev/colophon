// The check claude.spec.ts and pi.spec.ts both run, so the two agents pass the same assert.
import { type Terminal } from './kit.ts'

// The fake model holds its reply this long, so the turn outlasts the default minSeconds of 5.
export const REPLY_DELAY_MS = 6_000
export const TURN_LINE = /Turn: \d+[dhms]( \d+[hms])? · \S+ out · \d+ tps/

export async function checkTurnLine(term: Terminal, checks: Record<string, boolean>): Promise<void> {
  checks['the turn line shows after the reply'] = await term.wait(t => TURN_LINE.test(t), 30, 'turn-line')
  term.dump('turn-line')
}
