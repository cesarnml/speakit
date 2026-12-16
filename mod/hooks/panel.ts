// SpeakIt Panel: the voice used when SayIt is not installed. Replies are read in a Claude voice by
// the user's own SpeakIt Panel artifact, open beside the session; the mod hands it text through the
// artifact's database. This file holds the voice's pure parts: lines, liveness and timing.

import { ARTIFACTS, ArtifactsError, dbCreate, dbDelete, dbGet } from './artifacts'
import type { McpHost } from './artifacts'
import type { Chunk, Job, Playback } from './sayit'

export { ARTIFACTS, ArtifactsError }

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

/** Whether a panel window is open and listening now; undefined when the panel can't be read. */
export async function panelListening(h: PanelHost): Promise<boolean | undefined> {
  try {
    return isLive(await presence(h), await h.clock.now())
  } catch {
    return undefined
  }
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
export const PANEL_PAGE_VERSION = 13

// ── The networked part: the voice SpeakIt drives, through the panel's database ──────────────
// SayIt and the Mac voice answer speak, jobs, status, stop and control as processes; the panel
// answers them here. Nothing is read while idle. While a reply plays, its place is this module's
// own estimate; the panel's presence is read once near the estimated end and once after a command.

/** About how long the panel takes to start speaking a reply it was handed. */
const FIRST_SOUND_MS = 1_500
/** After a command, the panel is looked at once, this long after. */
const CHECK_AFTER_COMMAND_MS = 3_000
/** Once the estimate has run out, how often the panel is looked at until it says it is done. */
const CHECK_EVERY_MS = 5_000
/** While it plays, how often the panel is looked at anyway: its voice stops when you leave its session. */
const LOOK_EVERY_MS = 10_000
const BUSY = 'rate_limited'

export type PanelHost = McpHost & { clock: { now: () => Promise<number> } }

let slug: string | undefined
/** The panel's slug, set by findVoice; undefined when there is none. */
export function usePanel(s: string | undefined): void {
  slug = s
}

type Reading = {
  id: string
  lines: string[]
  rate: number
  state: 'waiting' | 'playing' | 'paused' | 'completed'
  audioMs: number // 1× audio heard before `since`
  since: number // when it last started counting
  checkAt?: number // the next look at the panel
  lookedAt?: number // the last look at the panel
  confirmed: boolean // the panel was seen to take it: only then can a look say it is over
  toldBusy: boolean
}
let reading: Reading | undefined
let seq = 0
let onBusy: (() => void) | undefined

/** Called once per reply when the panel says Claude's voice is busy. */
export function whenBusy(fn: () => void): void {
  onBusy = fn
}

/** The reply was written, but no panel is listening: it waits there for one. */
export class PanelNotArmed extends Error {
  job: Job
  constructor(job: Job) {
    super('SpeakIt Panel is not listening')
    this.job = job
  }
}

/** Whether a panel is set up (with any voice). */
export function hasPanel(): boolean {
  return slug !== undefined
}

/**
 * Under SayIt, the panel reads along: one small document each time the reading's place changes
 * (`reading/m<at>-<seq>`); the panel counts on from it by its own clock.
 */
export async function mirrorReading(h: McpHost, at: number, data: Record<string, unknown>): Promise<void> {
  await dbCreate(h, need(), `reading/m${at}-${++seq}`, data)
}

function need(): string {
  if (slug === undefined) throw new ArtifactsError('no SpeakIt Panel', 'no_panel')
  return slug
}

const clampRate = (r: number | undefined) => Math.min(1.5, Math.max(0.7, r ?? 1))

async function presence(h: McpHost): Promise<Presence | undefined> {
  const got = await dbGet(h, need(), 'panel/presence')
  return got.exists ? (got.data as unknown as Presence) : undefined
}

function heard(r: Reading, now: number): number {
  return r.audioMs + (r.state === 'playing' ? Math.max(0, now - r.since) * r.rate : 0)
}

// The reply as written, kept beside its spoken form: the panel shows it, the voice says the other.
const written: { spoken: string; text: string }[] = []
/** Remembers `text`, the reply as written, for its spoken form `spoken`. */
export function rememberWritten(spoken: string, text: string): void {
  written.unshift({ spoken, text })
  written.length = Math.min(written.length, 4)
}
/** The reply as written whose spoken form begins with `spoken`'s start (SayIt reports it as made). */
export function writtenFor(spoken: string): string | undefined {
  const head = spoken.slice(0, 80)
  return written.find(w => w.spoken.startsWith(head))?.text
}

/** Writes the reply for the panel. Throws PanelNotArmed when no panel is listening now. */
export async function panelSpeak(h: PanelHost, text: string, rate?: number): Promise<Job> {
  const s = need()
  const now = await h.clock.now()
  const id = `r${now}-${++seq}`
  const lines = toLines(text)
  const r = clampRate(rate)
  const doc: Record<string, unknown> = { id, at: now, lines, rate: r }
  // Shown as written when its paragraphs match the spoken ones; else the spoken lines are shown.
  const shown = toLines(writtenFor(text) ?? '')
  if (shown.length === lines.length) doc.shown = shown
  await dbCreate(h, s, `replies/${id}`, doc)
  reading = { id, lines, rate: r, state: 'waiting', audioMs: 0, since: now, toldBusy: false, confirmed: false }
  const job: Job = { id, state: 'queued', title: lines[0] ?? '' }
  if (!isLive(await presence(h).catch(() => undefined), now)) throw new PanelNotArmed(job)
  panelPlaying(id, now + FIRST_SOUND_MS)
  return job
}

/** The waiting reply started playing (the panel took it): the estimate counts from `at`. */
export function panelPlaying(id: string, at: number, confirmed = false): void {
  if (reading?.id !== id) return
  reading.state = 'playing'
  reading.audioMs = 0
  reading.since = at
  reading.checkAt = undefined
  reading.confirmed = confirmed
}

/** The panel was seen to take reply `id`: from now on a look at it can say the reply is over. */
export function panelConfirmed(id: string): void {
  if (reading?.id === id) reading.confirmed = true
}

/** The reply was handed over but not taken: it waits again. */
export function panelWaiting(id: string): void {
  if (reading?.id === id) reading.state = 'waiting'
}

/** The reply that waits for a panel, if one does. */
export function waitingReply(): string | undefined {
  return reading?.state === 'waiting' ? reading.id : undefined
}

/** The newest reply handed to the panel, in any state. */
export function currentReply(): string | undefined {
  return reading?.id
}

/** Looks at the panel when one look is due: the estimate ran out, or a command went out. */
async function refresh(h: McpHost, now: number): Promise<void> {
  const r = reading
  if (!r || !r.confirmed || (r.state !== 'playing' && r.state !== 'paused')) return
  const est = estimate(r.lines, 1, heard(r, now))
  const due = r.checkAt !== undefined
    ? now >= r.checkAt
    : r.state === 'playing' && (est.elapsed >= est.duration - 1 || now - Math.max(r.lookedAt ?? 0, r.since) >= LOOK_EVERY_MS)
  if (!due) return
  r.checkAt = undefined
  r.lookedAt = now
  const p = await presence(h).catch(() => undefined)
  if (reading !== r) return
  if (p?.error === BUSY && p.reply === r.id && !r.toldBusy) {
    r.toldBusy = true
    onBusy?.()
  }
  const isOn = p !== undefined && p.reply === r.id && (p.state === 'reading' || p.state === 'paused') && isLive(p, now)
  if (!isOn) {
    r.state = 'completed'
    return
  }
  // Where the panel really is: its paragraph, and whether it is paused.
  const at = est.chunks[p.paragraph ?? -1]
  if (at && p.paragraph !== est.line) {
    r.audioMs = at.audioStart * 1000
    r.since = now
  }
  if (p.state === 'paused' && r.state === 'playing') {
    r.audioMs = heard(r, now)
    r.state = 'paused'
  } else if (p.state === 'reading' && r.state === 'paused') {
    r.since = now
    r.state = 'playing'
  }
  // Still going past the estimate: look again a little later, not on every tick.
  const after = estimate(r.lines, 1, heard(r, now))
  if (r.state === 'playing' && after.elapsed >= after.duration - 1) r.checkAt = now + CHECK_EVERY_MS
}

export async function panelJobs(h: PanelHost): Promise<Job[]> {
  await refresh(h, await h.clock.now())
  const r = reading
  if (!r) return []
  const state = r.state === 'waiting' ? 'queued' : r.state
  return [{ id: r.id, state, title: r.lines[0] ?? '' }]
}

export async function panelStatus(h: PanelHost): Promise<Playback | undefined> {
  const now = await h.clock.now()
  await refresh(h, now)
  const r = reading
  if (!r || r.state === 'completed' || r.state === 'waiting') return { state: 'idle', title: '', elapsed: 0, duration: 0, generated: 0, rate: 1, text: '', chunks: [] }
  const est = estimate(r.lines, 1, heard(r, now))
  return {
    state: r.state,
    title: r.lines[0] ?? '',
    elapsed: est.elapsed,
    duration: est.duration,
    generated: est.duration,
    rate: r.rate,
    text: r.lines.join('\n\n'),
    chunks: est.chunks,
  }
}

async function command(h: PanelHost, op: string, value?: number): Promise<void> {
  const s = need()
  const now = await h.clock.now()
  const id = `c${now}-${++seq}`
  await dbCreate(h, s, `commands/${id}`, value === undefined ? { id, at: now, op } : { id, at: now, op, value })
}

/** A click on the bar at `seconds` of the reply: the panel reads from the paragraph there. */
export async function panelGoto(h: PanelHost, seconds: number): Promise<boolean> {
  const r = reading
  if (!r) return false
  const chunks = estimate(r.lines, 1, 0).chunks
  const at = chunks.findIndex(c => seconds < c.audioEnd)
  return panelControl(h, 'goto', at === -1 ? Math.max(0, chunks.length - 1) : at)
}

/** Stops the reply: a playing one through a command, a waiting one by taking it back. */
export async function panelStop(h: PanelHost): Promise<boolean> {
  const r = reading
  reading = undefined
  if (!r || r.state === 'completed') return true
  try {
    // Not yet known to be speaking: take the reply back, so a panel opened later won't read it.
    // A waiting one taken back was never spoken. Any other may be starting now, or the panel took
    // it since the last look: stop the voice too.
    if (r.state === 'waiting' || !r.confirmed) {
      if ((await forgetReply(h, r.id)) && r.state === 'waiting') return true
    }
    await command(h, 'stop')
    return true
  } catch {
    return false
  }
}

/** Pause, resume, speed or skip a paragraph (`value` ±1); false when it could not be sent. */
export async function panelControl(h: PanelHost, op: 'pause' | 'resume' | 'rate' | 'skip' | 'goto', value?: number): Promise<boolean> {
  const r = reading
  if (!r || r.state === 'waiting' || r.state === 'completed') return false
  const now = await h.clock.now()
  const v = op === 'rate' ? clampRate(value) : value
  // Shown at once: the band's next look at the reading must not find it as it was before the
  // click, while the command is still on its way to the panel. Put back if the write fails.
  const before = { state: r.state, audioMs: r.audioMs, since: r.since, rate: r.rate }
  const est = estimate(r.lines, 1, heard(r, now))
  if (op === 'pause' && r.state === 'playing') {
    r.audioMs = heard(r, now)
    r.state = 'paused'
  } else if (op === 'resume' && r.state === 'paused') {
    r.since = now
    r.state = 'playing'
  } else if (op === 'rate' && v !== undefined) {
    r.audioMs = heard(r, now)
    r.since = now
    r.rate = v
  } else if ((op === 'skip' || op === 'goto') && v !== undefined) {
    const line = op === 'skip' ? est.line + (v < 0 ? -1 : 1) : v
    const to = est.chunks[Math.min(est.chunks.length - 1, Math.max(0, line))]
    if (to) {
      r.audioMs = to.audioStart * 1000
      r.since = now
    }
  }
  try {
    await command(h, op, v)
  } catch {
    if (reading === r) Object.assign(r, before)
    return false
  }
  if (reading === r) r.checkAt = (await h.clock.now()) + CHECK_AFTER_COMMAND_MS
  return true
}

/** True when the panel has started speaking reply `id` (it deletes the document then). */
export async function pickedUp(h: McpHost, id: string): Promise<boolean> {
  return !(await dbGet(h, need(), `replies/${id}`)).exists
}

/** The panel's presence says it reports Claude's voice as busy for reply `id`. */
export async function panelBusy(h: McpHost, id: string): Promise<boolean> {
  const p = await presence(h).catch(() => undefined)
  return p?.error === BUSY && p.reply === id
}

/**
 * Takes a reply back, so a panel opened later doesn't read an old answer. True when it was still
 * there (the panel never started it); false when the panel had taken it already.
 */
export async function forgetReply(h: McpHost, id: string): Promise<boolean> {
  const s = need()
  const got = await dbGet(h, s, `replies/${id}`)
  if (reading?.id === id && reading.state === 'waiting') reading = undefined
  if (!got.exists || got.version === undefined) return false
  await dbDelete(h, s, `replies/${id}`, got.version)
  return true
}
