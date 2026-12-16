# colophon

The turn report for Claude Code and Pi: after each prompt's turn, one dim line with how long it took, how many tokens it wrote and how fast. In Claude Code the `Turn:` line shows in the terminal, which is the one surface that draws the line closing a turn; the `Agent:` line and `/colophon` work everywhere. On Pi a turn is the whole prompt, all its model requests and tool rounds together, as in Claude Code.

```
Turn: 23s · 2k out · 86 tps
```

Under the result of a subagent (Claude Code only), the sums of that subagent's turns:

```
Agent: 1m 5s · 1.5k out · 23 tps
```

On a narrow terminal the line drops the time first (`Turn: 2k out · 86 tps`), then shows the rate alone (`86 tps`).

colophon was split out of hairline 3.0.0.

## Install

Claude Code:

```sh
claude plugin marketplace add accodev/colophon
claude plugin install colophon@colophon
```

Pi:

```sh
pi install npm:@accodev/colophon
```

## Settings

| Setting | Default | What it does |
|---|---|---|
| `figures` | `time,out,tps` | Which figures show, in this order. Unknown words are ignored; empty means the default. |
| `subagents` | `true` | The `Agent:` line under subagent results. |
| `minSeconds` | `5` | Turns shorter than this get no line. `0` shows every turn. |

Claude Code: set them in the plugin's options.

Pi: a `colophon` key in Pi's `settings.json`. Pi reads its settings at startup and on `/reload`, so an edit applies after `/reload`:

```json
{ "colophon": { "figures": ["time", "out", "tps"], "subagents": true, "minSeconds": 5 } }
```

Pi shows extensions no subagent turns, so Pi draws only the `Turn:` line and ignores `subagents`.

## Command

| Command | Answer |
|---|---|
| `/colophon` | The session so far: turns, time, output tokens; the average, fastest and slowest rate; the subagent runs (Claude Code only). |
| `/colophon N` | A table of the last N turns (1 to 50), each subagent run on its own row marked `agent`. |
| `/colophon off` | Hides the lines for the rest of the session. |
| `/colophon on` | Shows them again. |

```
14 turns · 38m 12s · 61k out
average 27 tps · fastest 86 tps (turn 9) · slowest 3 tps (turn 14)
subagents: 3 runs · 4m 40s · 9.8k out
```

Fastest and slowest leave out aborted turns and those shorter than `minSeconds`.

In Claude Code the records live in memory: a new session, `/clear` or `/reload-plugins` starts them afresh.

On Pi the lines are entries in the session file, so they are part of the session: a resumed session shows them again, `/colophon off` stops new lines only, and `/colophon` counts the turns of this run. Sessions from hairline 2.x show their turn reports as colophon lines too; `/colophon` does not count them.

## Development

```sh
npm ci
claude plugin validate .
claude plugin test .
npm run typecheck:pi
npm run test:pi
npm run e2e:claude
npm run e2e:pi
```

See `AGENTS.md` for the rules.
