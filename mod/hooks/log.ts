// One event log shared by every session: ~/.claude/speakit/events.log. Each line is a time, the
// session (its first 8 characters) and what SpeakIt did, so a quirk that spans sessions, like a
// key press two sessions both answered, can be read back in order:
//
//   2026-12-10T06:39:14.120Z a1b2c3d4 press: play last reply 3f9a1c 812 chars
//
// Lines go through `tee -a` (an append the OS keeps whole for short lines), so sessions writing at
// once never cut into each other. Logging never waits and never fails a caller.

export const EVENTS_LOG = '.claude/speakit/events.log'
const KEEP_BYTES = 512 * 1024 // past this, a session start moves it to events.old.log

export type LogHost = {
  env: { get: (name: string) => Promise<string | undefined> }
  process: { run: (argv: readonly string[], init?: { stdin?: string; timeoutMs?: number }) => Promise<unknown> }
  session: { id: () => Promise<string> }
}

let path: Promise<string | undefined> | undefined
let who: Promise<string> | undefined

function logPath($: LogHost): Promise<string | undefined> {
  path ??= $.env
    .get('HOME')
    .then(home => (home ? `${home.replace(/\/$/, '')}/${EVENTS_LOG}` : undefined))
    .catch(() => undefined)
  return path
}

/** Writes one line; returns at once. `text` is kept to one line of at most 300 characters. */
export function logEvent($: LogHost, text: string): void {
  who ??= $.session.id().then(id => id.slice(0, 8)).catch(() => '?')
  void (async () => {
    const file = await logPath($)
    if (!file) return
    const line = `${new Date().toISOString()} ${await who} ${text.replace(/\s+/g, ' ').slice(0, 300)}\n`
    await $.process.run(['/usr/bin/tee', '-a', file], { stdin: line, timeoutMs: 2_000 })
  })().catch(() => undefined)
}

/** At a session start: moves a log past its size to events.old.log, so it never grows unbounded. */
export async function trimLog($: LogHost & { fs: { stat: (p: string) => Promise<{ size: number }>; rename: (a: string, b: string) => Promise<void> } }): Promise<void> {
  const file = await logPath($)
  if (!file) return
  const size = await $.fs.stat(file).then(s => s.size).catch(() => 0)
  if (size > KEEP_BYTES) await $.fs.rename(file, file.replace(/\.log$/, '.old.log')).catch(() => undefined)
}

/**
 * A reply as the log names it: a fingerprint and its length, never its words, so the log (and a
 * bug report made from it) holds nothing Claude said. The same reply always has the same print.
 */
export function gist(text: string): string {
  let h = 0x811c9dc5 // FNV-1a, 32 bits: enough to tell a session's replies apart
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return `reply ${(h >>> 0).toString(16).padStart(8, '0').slice(0, 6)} ${text.length} chars`
}
