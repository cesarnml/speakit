// SpeakIt Panel: the voice used when SayIt is not installed. Replies are read in a Claude voice by
// the user's own SpeakIt Panel artifact, open beside the session; the mod hands it text through the
// artifact's database. This file holds the voice's pure parts: lines, liveness and timing.

import type { Chunk } from './sayit'

/** The `useVoice` prefix that marks the panel voice. */
export const PANEL = 'panel'
/** The voice accepts rates 0.7–1.5. */
export const PANEL_RATES = [1, 1.25, 1.5]
/** Characters per second at 1×, as the helper's CHARS_PER_SECOND: the estimate's pace. */
export const PANEL_CPS = 15
/** Characters per line handed to the voice (its cap is 2,000). */
export const LINE_MAX = 1800
/** Presence older than this, or closed, means nobody is listening. */
export const LIVE_MS = 90_000

/** What the panel reports in `panel/presence`. `error: 'rate_limited'` while the voice refuses. */
export type Presence = {
  armedAt: number
  seenAt: number
  state: 'listening' | 'reading' | 'paused' | 'closed'
  reply?: string
  paragraph?: number
  paragraphs?: number
  error?: string
}

/** Cuts a run with no sentence end into pieces under the cap, at the last space before it, or hard. */
function cutLong(text: string): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > LINE_MAX) {
    const space = rest.lastIndexOf(' ', LINE_MAX)
    const at = space > 0 ? space : LINE_MAX
    out.push(rest.slice(0, at))
    rest = rest.slice(at).replace(/^ /, '')
  }
  out.push(rest)
  return out
}

/**
 * The text as lines for the voice: one per paragraph (blank-line separated), each at most
 * LINE_MAX characters. A longer paragraph is packed sentence by sentence; a sentence over the cap
 * is cut at a space, or hard. No word is dropped.
 */
export function toLines(text: string): string[] {
  const lines: string[] = []
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim()
    if (p === '') continue
    if (p.length <= LINE_MAX) {
      lines.push(p)
      continue
    }
    let line = ''
    for (const sentence of p.split(/(?<=[.!?]["')\]]*)\s+/)) {
      for (const piece of cutLong(sentence)) {
        if (line === '') line = piece
        else if (line.length + 1 + piece.length <= LINE_MAX) line += ' ' + piece
        else {
          lines.push(line)
          line = piece
        }
      }
    }
    if (line !== '') lines.push(line)
  }
  return lines.filter(l => l.trim() !== '')
}

export function isLive(p: Presence | undefined, now: number): boolean {
  return p !== undefined && p.state !== 'closed' && now - p.seenAt <= LIVE_MS
}

/**
 * Where the panel is likely to be, `playedMs` of wall-clock time into a reply read at `rate`.
 * Times are seconds of audio at 1× (the Playback convention); chunks index the lines joined by
 * blank lines, one chunk per line.
 */
export function estimate(
  lines: readonly string[],
  rate: number,
  playedMs: number,
): { elapsed: number; duration: number; line: number; chunks: Chunk[] } {
  const chunks: Chunk[] = []
  let char = 0
  let audio = 0
  for (const line of lines) {
    const length = line.length / PANEL_CPS
    chunks.push({ textStart: char, textEnd: char + line.length, audioStart: audio, audioEnd: audio + length })
    char += line.length + 2
    audio += length
  }
  const duration = audio
  const elapsed = Math.min(duration, Math.max(0, (playedMs / 1000) * rate))
  const at = chunks.findIndex(c => elapsed < c.audioEnd)
  const line = at === -1 ? Math.max(0, chunks.length - 1) : at
  return { elapsed, duration, line, chunks }
}

/** The panel page's version (mod/panel/index.html's speakit-panel-version meta). Raise both together. */
export const PANEL_PAGE_VERSION = 1
