import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, StateDollar, StoreDeleteCall, StoreGetCall, StoreSetCall } from 'claude-code'

import type { BandNote, Bar, VoiceShown, Following, Idle, LastReply, Player, ReplyChoice, ReplyText } from '../types'
import { leftOut } from './fit'
import type { Piece } from './fit'
import { REPLIES_KEPT, answersIn, isSpoken, lastAnswer, replyLabel } from './replies'
import type { Row } from './replies'
import { formatRate, formatTime, nextRate, wordAt } from './player'
import { CLOCK_COLUMNS } from './clock'
import type { ClockProps } from './clock'
import { CELL_PX, SCRUB_COLUMNS, SCRUB_PX, drawnBarPx } from './scrub'
import { SAYIT_CLI, SayItNotRunning, VOICE_DID_NOT_START, control, isLive, listJobs, speak, status, stopIfLive, useVoice } from './sayit'
import {
  ARTIFACTS,
  ArtifactsError,
  PANEL,
  PANEL_RATES,
  PanelNotArmed,
  currentReply,
  hasPanel,
  rememberWritten,
  writtenFor,
  mirrorReading,
  panelGoto,
  panelListening,
  panelStop,
  forgetReply,
  panelBusy,
  panelConfirmed,
  panelControl,
  panelPlaying,
  panelWaiting,
  pickedUp,
  usePanel,
  waitingReply,
  whenBusy,
} from './panel'
import type { PanelHost } from './panel'
import { createPanel, ensurePanelCurrent, findPanel, storedPanel } from './panel-setup'
import type { Host, Playback } from './sayit'
import { HELP, addEntry, lexiconFor, listEntries, removeEntry } from './dictionary'
import type { DictionaryHost } from './dictionary'
import { optionsFor, parseCommandArgs, toReadable, toSpeech } from './speech'
import { gist, logEvent, trimLog } from './log'
import type { LogHost } from './log'

/** One line in the shared event log (~/.claude/speakit/events.log), for reading back quirks. */
const ev = ($: unknown, text: string) => logEvent($ as LogHost, text)

// Steps 4 and 5: speak each finished reply while auto-read is on, stop it when a new prompt goes
// in, and show a player on the hint line while it plays. Viewed-session rules and text cleanup
// come in later steps (README.md, "Build order").

// Shared by every session through $.store (each desktop session is its own process):
const AUTO_READ_KEY = 'autoRead' // the global switch; unset means on
const READING_KEY = 'readingJobs' // ids of the SayIt jobs replies were sent as, newest first
const PROMPTS_KEY = 'promptSeq' // bumped by each person's prompt in any session
const RATE_KEY = 'rate' // the speed last chosen in the player; unset means SayIt's own setting
const KEEP_JOBS = 5

// Mirrors in $.state, so a write redraws the hint line. A draw may not write state, so the
// mirrors are synced in events instead: session start, reply end, prompt, and a click.
const autoRead = atom({ plugin: 'speakit', key: 'autoRead' } as const, true)
const hasSayIt = atom({ plugin: 'speakit', key: 'hasSayIt' } as const, true)
const player = atom({ plugin: 'speakit', key: 'player' } as const, null as Player)
const following = atom({ plugin: 'speakit', key: 'following' } as const, null as Following)
const bar = atom({ plugin: 'speakit', key: 'bar' } as const, null as Bar)
const idleShown = atom({ plugin: 'speakit', key: 'idle' } as const, { duration: 0, rate: 1 } as Idle)
const lastReply = atom({ plugin: 'speakit', key: 'lastReply' } as const, null as LastReply)
const waiting = atom({ plugin: 'speakit', key: 'waiting' } as const, false as boolean)
const panelLink = atom({ plugin: 'speakit', key: 'panelLink' } as const, null as string | null)
// Whether the Artifacts pane (where the panel shows) is open beside the session, as last seen: the
// app tells SpeakIt nothing when the pane is closed by its own ×, so it is looked at again at each
// click on ▤, each reply and each session start.
const paneOpen = atom({ plugin: 'speakit', key: 'paneOpen' } as const, false as boolean)
// Whether /speakit has hidden the player above the prompt, in this session.
const playerHidden = atom({ plugin: 'speakit', key: 'playerHidden' } as const, false as boolean)
// Which watcher looks at SayIt: each session start (a reload's, or a second start in one load)
// starts a new one, and the older one stops at its next look.
const sayItWatcher = atom({ plugin: 'speakit', key: 'sayItWatcher' } as const, '' as string)
const paneWatcher = atom({ plugin: 'speakit', key: 'paneWatcher' } as const, '' as string)
const THIS_LOAD = String(Math.random())
let watchSeq = 0
const voiceShown = atom({ plugin: 'speakit', key: 'voiceShown' } as const, { sayIt: 'on', speaker: null } as VoiceShown)
const bandNotes = atom({ plugin: 'speakit', key: 'bandNotes' } as const, [] as BandNote[])
// The band's picker: this session's past replies, newest first, and the one picked (null: the newest).
const replyChoices = atom({ plugin: 'speakit', key: 'replyChoices' } as const, [] as ReplyChoice[])
const bandRoom = atom({ plugin: 'speakit', key: 'bandRoom' } as const, null as number | null) // the band's width in cells, as last laid out
const chosenReply = atom({ plugin: 'speakit', key: 'chosenReply' } as const, null as string | null)

/** Says `text` on the band, in place of a toast: it stays until what `until` names clears it. */
async function say($: StateDollar, text: string, until: BandNote['until'] = 'reply'): Promise<void> {
  await update($, bandNotes, ns => [...ns.filter(n => n.until !== until), { text, until }])
}
/** Clears the band's message of kind `until`, if there is one: the one under it shows again. */
async function unsay($: StateDollar, until: BandNote['until']): Promise<void> {
  if (!(await read($, bandNotes)).some(n => n.until === until)) return
  await update($, bandNotes, ns => ns.filter(n => n.until !== until))
}
/** The pid of this session's key helper, kept across a reload so the next load can start it again. */
const barColumns = atom({ plugin: 'speakit', key: 'barColumns' } as const, null as number | null) // the bar's slot, as last laid out
const keysHelper = atom({ plugin: 'speakit', key: 'keysHelper' } as const, null as number | null)

// While this session's reply plays, the player ticks its clock locally every TICK_MS and asks SayIt
// only every CHECK_EVERY ticks (one `jobs` and one `status` call), and nothing at all when idle.
const TICK_MS = 1_000
const CHECK_EVERY = 2
const MAX_MISSES = 3 // checks SayIt may fail in a row before the player gives up on it
const ADOPT_TRIES = 4 // looks, a tick apart, for a job the last load was following
const RATE_SETTLE_MS = 500 // a speed is applied once the clicks stop for this long

// Prompts that mean "the person moved on": their own submissions, not notifications or peers.
const PERSON_ORIGINS = new Set(['composer', 'bridge', 'sdk'])

const SAYIT_SITE = 'https://sayit.sh'
const GET_SAYIT = 'Install SayIt to hear replies: sayit.sh'

// Text presentation, so no font draws these as colour emoji of another width.
const PAUSE = '\u23F8\uFE0E'
const SKIP_S = 10
const PLAY = '\u25B6\uFE0E'

// SpeakIt's signal teal (brand/README.md): the chip's words and its mark.
const TEAL = '#13A08F'

/**
 * The mark: a white 〰 wave in a teal speech bubble; off, a grey bubble gone flat. While a reply plays the wave
 * scrolls through the bubble, one period every 1.2 s, drawn by the surface's own CSS: no ticks
 * of ours. Still, it is the logo as is.
 */
export function markSvg(isMoving: boolean, isOn = true): string {
  const bubble = 'M12 9h40a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H29l-11 9v-9h-6a8 8 0 0 1-8-8V17a8 8 0 0 1 8-8z'
  if (!isOn) {
    // Off: a grey bubble whose wave has gone flat, cut out of it so any background shows through.
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><mask id="flat">' +
      '<rect width="64" height="64" fill="#fff"/><path d="M17 28h30" stroke="#000" stroke-width="5" stroke-linecap="round"/>' +
      `</mask></defs><path d="${bubble}" fill="${DIM_MARK}" mask="url(#flat)"/></svg>`
    )
  }
  const wave = isMoving
    ? `<g clip-path="url(#in)"><path class="w" d="M-2 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0t8.5 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g>`
    : `<path d="M15 28q4.25-8 8.5 0t8.5 0t8.5 0t8.5 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`
  const motion = isMoving
    ? '<style>.w{animation:s 1.2s linear infinite}@keyframes s{from{transform:translateX(0)}to{transform:translateX(-17px)}}@media (prefers-reduced-motion:reduce){.w{animation:none}}</style><defs><clipPath id="in"><rect x="12" y="18" width="40" height="20"/></clipPath></defs>'
    : ''
  // On: a teal bubble with a white wave.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${motion}<path d="${bubble}" fill="${TEAL}"/>${wave}</svg>`
}

// Per-process memory; a hot reload starts it over. The store's PROMPTS_KEY covers other
// sessions; promptCount covers a prompt in this session before its store write lands.
//
// The player works in the reply's own time. A speed change or a jump back re-speaks part of the
// reply as a new job: `offset` and `charOffset` are where that job starts in the reply (seconds,
// characters); `reply` is SayIt's report on the job that spoke the reply from its start, whose
// text is the whole reply and whose timing places every sentence before the part.
// `generation` is bumped by everything that replaces or ends the job the player follows, so an
// older follower or re-speak learns it was overtaken and bows out.
const session = {
  promptCount: 0,
  startingRead: undefined as number | undefined, // the start (of `starts`) not yet playing
  offeredSayIt: false, // SayIt was offered, or its offer skipped, in this session
  offeredPanel: false, // the read-along panel was offered (SayIt users), or its offer skipped
  pauseOnPlay: undefined as number | undefined, // the key pressed while that start was on its way
  pauseGen: undefined as number | undefined, // the reading (generation) to pause once it plays
  watching: undefined as string | undefined,
  title: undefined as string | undefined, // SayIt's title for the watched job, to know its reports
  playback: undefined as Playback | undefined, // SayIt's last report on the watched job
  reply: undefined as ReplyText | undefined,
  offset: 0,
  charOffset: 0,
  audioRate: 1, // the speed the watched job really plays at; the label may show a pending one
  generation: 0,
  starts: 0, // bumped by each readAloud: the latest start wins
  rateOnResume: undefined as number | undefined, // a speed chosen while paused, applied by ▶
  respeakOnResume: false, // paused, a seek moved before the part SayIt holds: ▶ re-speaks from there
  heldAt: 0, // with respeakOnResume, where SayIt holds the paused job, in reply time
  anchor: undefined as { elapsed: number; at: number; isPlaying: boolean; rate: number; duration: number } | undefined,
  barSeq: 0,
  drawSeq: 0, // bumped by each draw of the band: its Clients count on from that draw
  rateClicks: 0,
  micOpens: 0, // bumped each time an app turns the mic on while a reply is read or on its way
  resumes: 0, // bumped each time ▶ or the key resumes a paused reply
  stops: 0, // bumped by each ■ and prompt: a re-speak SayIt starts after one is stopped at once
  pendingRate: undefined as number | undefined,
  respeaking: undefined as number | undefined, // the generation of a re-speak SayIt has not answered yet
  seekAfter: undefined as number | undefined, // a seek made meanwhile, in reply time: applied once it answers
  soughtOnRefusal: false, // a held seek moved the reading a refused re-speak left playing
  // The last job SayIt took, as it would be followed: a re-speak refused after it waited its turn
  // goes on with this one, not the job that played when it was asked for.
  taken: undefined as (NonNullable<Following> & { seq: number }) | undefined,
  takenSeq: 0,
  followed: -1, // the generation the newest follower started at: unequal to `generation`, none follows
}

type StoreHost = { store: { get: StoreGetCall; set: StoreSetCall; delete: StoreDeleteCall } }
type ToastHost = { ui: { toast: (text: string) => unknown } }
type AskHost = { ui: { ask: (question: string, options: { header: string; options: string[] }) => Promise<string> } }
type RunHost = { process: { run: (argv: string[], init: { timeoutMs: number }) => Promise<unknown> } }
type FsHost = { fs: { exists: (path: string) => Promise<boolean> } }
type ClockHost = {
  clock: { now: () => Promise<number>; after: (ms: number, fn: () => void) => { cancel: () => void } }
}

/**
 * Waits `ms` on a timer of its own. Not `$.clock.sleep`: a sleep is the calling hook's own time,
 * paid from its budget, and a button press's budget is short, so a follower started by ▶ or a speed
 * change died within seconds (the player dropped to 0:00 while SayIt spoke on).
 */
function wait($: ClockHost, ms: number): Promise<void> {
  return new Promise(resolve => {
    $.clock.after(ms, resolve)
  })
}

async function isAutoReadOn($: StoreHost): Promise<boolean> {
  return (await $.store.get(AUTO_READ_KEY)) !== false
}

async function promptSeq($: StoreHost): Promise<number> {
  const seq = await $.store.get(PROMPTS_KEY)
  return typeof seq === 'number' ? seq : 0
}

async function chosenRate($: StoreHost): Promise<number | undefined> {
  const rate = await $.store.get(RATE_KEY)
  return typeof rate === 'number' && rate >= 0.5 && rate <= 3 ? rate : undefined
}

async function readingJobs($: StoreHost): Promise<{ ids: string[]; version: number }> {
  const held = await $.store.get(READING_KEY, { isVersioned: true })
  const ids = Array.isArray(held.value) ? held.value.filter((v): v is string => typeof v === 'string') : []
  return { ids, version: held.version }
}

let startsInLine: Promise<unknown> = Promise.resolve()

/**
 * Runs `start` once every SayIt start sent before it has been answered. Each `speak` interrupts
 * what plays, so SayIt must take them in the order they were sent: a re-speak taken after a newer
 * reply would cancel that reply, and no check after `speak` returns can undo it.
 */
function inLine<T>(start: () => Promise<T>): Promise<T> {
  const turn = startsInLine.then(start, start)
  startsInLine = turn.catch(() => undefined)
  return turn
}

/** The SayIt jobs this session started, newest first: what it stops as it ends. */
const ownJobs: string[] = []

/** Records `id` as a reply being read, keeping the few newest. */
async function rememberJob($: StoreHost, id: string): Promise<void> {
  ownJobs.unshift(id)
  ownJobs.splice(KEEP_JOBS)
  const { ids } = await readingJobs($)
  await $.store.set(READING_KEY, [id, ...ids.filter(x => x !== id)].slice(0, KEEP_JOBS))
}

const BAR_DRIFT_S = 0.6 // how far the drawn bar may drift from SayIt's word before it is re-anchored

/**
 * Anchors the reading's clock where the player is now: the time, the bar and position() all count
 * on from here. Called after every write to `player`, so the anchor never parts from it.
 */
async function syncBar($: StateDollar & ClockHost): Promise<void> {
  const cur = await read($, player)
  if (!cur || cur.duration <= 0) {
    session.anchor = undefined
    await update($, bar, () => null)
    return
  }
  const now = await $.clock.now()
  const isPlaying = cur.state === 'playing'
  const rate = session.audioRate
  const elapsed = Math.min(cur.elapsed, cur.duration)
  session.anchor = { elapsed, at: now, isPlaying, rate, duration: cur.duration }
  readAlong($)
  const seq = (session.barSeq += 1)
  await update($, bar, (): Bar => ({
    fraction: Math.min(1, elapsed / cur.duration),
    seconds: isPlaying ? Math.max(0, (cur.duration - elapsed) / Math.max(0.1, rate)) : 0,
    isPlaying,
    seq,
    elapsed,
    duration: cur.duration,
    rate,
  }))
}

// ── The panel reads along with SayIt ──────────────────────────────────────────────────────────
// Each time the band re-anchors (a start, pause, seek, speed, a longer reply as SayIt makes more),
// the panel gets where the reply is; its own clock counts on from there. Steady play writes
// nothing. The first write for a reply carries SayIt's text and sentence timings.

let lookedUp = false // this session's panel lookup worked: "none" is known, not a failed look

const along = {
  key: undefined as string | undefined, // the reply the panel shows: kept across re-speaks of it
  sent: undefined as { key: string; state: string; elapsed: number; at: number; rate: number; textKey: string } | undefined,
  chain: Promise.resolve() as Promise<unknown>,
}

/** Sends the anchor to the panel when it says something new. Writes go one at a time, in order. */
function readAlong($: unknown): void {
  const a = session.anchor
  const text = session.reply
  if (voice !== 'sayit' || !hasPanel() || !a || !text) return
  const key = (along.key ??= `r${a.at}`)
  const state = a.isPlaying ? 'playing' : 'paused'
  const textKey = `${text.text.length}:${text.chunks.length}`
  const last = along.sent?.key === key ? along.sent : undefined
  if (last && last.state === state && Math.abs(last.rate - a.rate) < 0.01 && last.textKey === textKey) {
    const counted = last.elapsed + (state === 'playing' ? ((a.at - last.at) / 1000) * last.rate : 0)
    if (Math.abs(counted - a.elapsed) < 1) return // where the panel's clock already has it
  }
  const sent = { key, state, elapsed: a.elapsed, at: a.at, rate: a.rate, textKey }
  along.sent = sent
  const data: Record<string, unknown> = { reply: key, state, elapsed: a.elapsed, duration: a.duration, rate: a.rate, at: a.at }
  if (last?.textKey !== textKey) Object.assign(data, { text: text.text, chunks: text.chunks, written: writtenFor(text.text) })
  along.chain = along.chain
    .then(() => mirrorReading($ as unknown as PanelHost, a.at, data))
    .catch(() => {
      // Not written: the next change sends everything again, the text included.
      if (along.sent === sent) along.sent = undefined
    })
}

/** The reading ended: the panel stops following it. */
function readAlongStopped(at: number, $: unknown): void {
  const last = along.sent
  along.key = undefined
  if (!last || last.state === 'stopped' || !hasPanel()) return
  along.sent = { ...last, state: 'stopped' }
  along.chain = along.chain.then(() => mirrorReading($ as unknown as PanelHost, at, { reply: last.key, state: 'stopped', at })).catch(() => undefined)
}

/** Where the reply is at `now` (ms), counted on from anchor `a`, up to its end. */
function countedFrom(a: NonNullable<typeof session.anchor>, now: number): number {
  const run = a.isPlaying ? ((now - a.at) / 1000) * a.rate : 0
  return Math.max(0, Math.min(a.duration, a.elapsed + run))
}

/** The drawn bar from reply time `t`: its fill now, and how long it glides from there. */
function barFrom(t: number, b: NonNullable<Bar>): Bar {
  return {
    ...b,
    fraction: b.duration > 0 ? Math.min(1, t / b.duration) : 0,
    seconds: b.isPlaying ? Math.max(0, (b.duration - t) / Math.max(0.1, b.rate)) : 0,
  }
}

/** Writes the player and anchors its clock there: the one way the player's time or state changes. */
async function showPlayer($: StateDollar & ClockHost, next: (cur: Player) => Player): Promise<void> {
  await update($, player, next)
  void syncGlobalKey($).catch(() => undefined)
  await syncBar($)
}

/** Takes SayIt's report on the watched job into the player, in the reply's own time. */
async function takeReport($: Host & StoreHost & StateDollar & ClockHost, p: Playback, isPaused: boolean): Promise<void> {
  session.playback = p
  session.audioRate = p.rate
  if (session.offset === 0 && (session.reply?.text !== p.text || session.reply.chunks.length !== p.chunks.length)) {
    // As SayIt makes more of it; kept for a reload too, where the module starts over.
    const reply: ReplyText = { text: p.text, chunks: p.chunks }
    session.reply = reply
    const id = session.watching
    await update($, following, (f): Following => (f && f.id === id ? { ...f, reply } : f))
  }
  if (!isPaused && (session.rateOnResume !== undefined || session.respeakOnResume)) {
    // Resumed outside the player (SayIt's own controls): what waited for ▶ is let go, and the
    // label shows the speed that really plays.
    session.rateOnResume = undefined
    session.respeakOnResume = false
    session.pendingRate = undefined
  }
  const held = isPaused && session.respeakOnResume ? (await read($, player))?.elapsed : undefined
  const next: NonNullable<Player> = {
    state: isPaused ? 'paused' : 'playing',
    // Paused after a seek back that ▶ will re-speak from: the time stays where it was sought to,
    // not where SayIt's paused job is.
    elapsed: held ?? session.offset + p.elapsed,
    duration: session.offset + p.duration,
    // A speed being chosen shows at once, and one chosen while paused shows until ▶.
    rate: session.pendingRate ?? (isPaused ? session.rateOnResume : undefined) ?? p.rate,
  }
  // Written only when something shows a change: the state, the speed, the length, or SayIt's word
  // drifting from where the clock counted to. Steady playback writes nothing. The anchor must agree
  // too: one counting at another speed or state would drift from here on.
  const cur = await read($, player)
  const a = session.anchor
  if (
    cur &&
    a &&
    cur.state === next.state &&
    cur.rate === next.rate &&
    a.isPlaying === !isPaused &&
    a.rate === p.rate &&
    Math.abs(cur.duration - next.duration) < 0.3 &&
    Math.abs(a.duration - next.duration) < 0.3
  ) {
    const counted = a.elapsed + (a.isPlaying ? (((await $.clock.now()) - a.at) / 1000) * a.rate : 0)
    if (Math.abs(counted - next.elapsed) < BAR_DRIFT_S) return
  }
  await showPlayer($, (): Player => next)
  if (!isPaused && session.pauseGen !== undefined && session.pauseGen === session.generation) {
    session.pauseGen = undefined
    await togglePause($)
  }
}

/** Where the reply is now: the player's anchor, counted on at the playing speed. */
async function position($: StateDollar & ClockHost, cur: NonNullable<Player>): Promise<number> {
  const a = session.anchor
  if (!a) return cur.elapsed
  if (!a.isPlaying) return a.elapsed // held there, however long ago it was set
  if (cur.state !== 'playing') return cur.elapsed
  return Math.min(cur.duration, countedFrom(a, await $.clock.now()))
}

/** Whether `p` reports the watched job, not one it interrupted or one waiting before it. */
function isOurs(p: Playback | undefined): p is Playback {
  return p !== undefined && p.state !== 'idle' && (session.title === undefined || p.title === session.title)
}

/**
 * Shows the player while job `id` plays, keeps its clock, and takes it away when the job ends.
 * The player starts at `at` in the reply (the job's start, unless said), anchored there at `rate`.
 */
async function followPlayback(
  $: Host & StoreHost & StateDollar & ClockHost,
  job: { id: string; title?: string },
  rate: number,
  isPaused = false,
  at = session.offset,
): Promise<void> {
  const generation = session.generation
  const id = job.id
  const isMine = () => session.watching === id && session.generation === generation
  session.followed = generation
  session.watching = id
  void watchMic($ as unknown as MicHost, false).catch(() => undefined) // on already, but for a reading adopted after a reload
  session.title = job.title
  session.playback = undefined
  session.audioRate = rate
  const kept: Following = { id, title: job.title, rate, offset: session.offset, charOffset: session.charOffset, reply: session.reply }
  await update($, following, () => kept)
  // Anchored at once: a clock left on the last job's anchor would count at its speed and state.
  await showPlayer($, (cur): Player => ({
    state: isPaused ? 'paused' : 'playing',
    elapsed: at,
    duration: Math.max(cur?.duration ?? 0, at),
    rate: session.pendingRate ?? rate,
  }))
  let misses = 0
  try {
    const first = await status($) // the reply's length, before the first check
    if (!isMine()) return
    if (isOurs(first)) await takeReport($, first, isPaused)
    for (let tick = 1; isMine(); tick++) {
      await wait($, TICK_MS)
      if (!isMine()) break
      // Between checks nothing is written: the clock and the bar count on by themselves, and a write
      // would redraw the whole band (every hover flickered once a second).
      if (tick % CHECK_EVERY !== 0) continue
      const jobs = await listJobs($)
      if (!isMine()) break // overtaken while SayIt answered
      if (jobs === undefined) {
        // A hiccup: keep the player as it is, unless SayIt keeps failing.
        if (++misses >= MAX_MISSES) break
        continue
      }
      misses = 0
      const found = jobs.find(j => j.id === id)
      if (!isLive(found)) break
      const paused = found?.state === 'paused'
      // Only our job's report is ours: while it waits in SayIt's queue, the report is someone else's.
      const report = found?.state === 'playing' || paused ? await status($) : undefined
      if (!isMine()) break
      if (isOurs(report)) await takeReport($, report, paused)
      else {
        // Paused or resumed elsewhere, its report not ours to read: held or counted on from here.
        const now = await read($, player)
        const state = paused ? 'paused' : 'playing'
        if (now && now.state !== state) {
          const at = await position($, now)
          await showPlayer($, (cur): Player => cur && { ...cur, elapsed: at, state })
        }
      }
    }
  } finally {
    // Checked again after the handover's look: a newer reply may have taken over meanwhile.
    if (isMine() && !(await followRecorded($, id)) && isMine()) await endPlayer($)
  }
}

/**
 * After a start that ended speaking nothing (refused, failed, overtaken): if it had overtaken the
 * reading's follower meanwhile (a re-speak it dropped from the line had), and the player still
 * shows, follows the job SayIt last took, else the one watched, while SayIt has it live.
 */
async function followIfOrphaned($: Host & StoreHost & StateDollar & ClockHost): Promise<void> {
  const generation = session.generation
  if (session.followed === generation || !(await read($, player))) return
  const jobs = await listJobs($)
  if (session.generation !== generation || session.followed === generation) return
  const t = session.taken
  const watched = session.watching
  const pick: NonNullable<Following> | undefined =
    t && isLive(jobs?.find(j => j.id === t.id))
      ? t
      : watched && isLive(jobs?.find(j => j.id === watched))
        ? { id: watched, title: session.title, rate: session.audioRate, offset: session.offset, charOffset: session.charOffset }
        : undefined
  if (!pick) {
    await endPlayer($)
    return
  }
  session.generation++
  session.offset = pick.offset
  session.charOffset = pick.charOffset
  session.reply = pick.reply ?? session.reply
  const isPaused = jobs?.find(j => j.id === pick.id)?.state === 'paused'
  void followPlayback($, pick, pick.rate, isPaused).catch(() => undefined)
}

/**
 * When the followed job `id` ends: if `following` now names another job SayIt still has live (a
 * re-speak a reload's earlier load started), follows that one instead. True when it took over.
 */
async function followRecorded($: Host & StoreHost & StateDollar & ClockHost, id: string): Promise<boolean> {
  const generation = session.generation
  const record = await read($, following)
  if (!record || record.id === id) return false
  const live = (await listJobs($))?.find(j => j.id === record.id)
  if (session.generation !== generation || !isLive(live)) return false
  session.generation++
  session.offset = record.offset
  session.charOffset = record.charOffset
  session.reply = record.reply ?? session.reply
  void followPlayback($, record, record.rate, live?.state === 'paused').catch(() => undefined)
  return true
}

/** Takes the player away at once, when this session stops or loses the reply. */
async function endPlayer($: StateDollar): Promise<void> {
  if (along.sent && along.sent.state !== 'stopped') readAlongStopped(await ($ as unknown as ClockHost).clock.now(), $)
  else along.key = undefined
  session.generation++
  session.watching = undefined
  unwatchMicIfIdle()
  session.title = undefined
  session.playback = undefined
  session.reply = undefined
  session.pendingRate = undefined
  session.offset = 0
  session.charOffset = 0
  session.anchor = undefined
  session.rateOnResume = undefined
  session.respeakOnResume = false
  session.respeaking = undefined
  session.seekAfter = undefined
  session.soughtOnRefusal = false
  const last = await read($, player)
  // Only the length: the speed shown idle is the saved one (applyRate keeps it), not a pending one.
  if (last && last.duration > 0) await update($, idleShown, (cur): Idle => ({ ...cur, duration: last.duration }))
  await update($, following, () => null)
  await update($, bar, () => null)
  await update($, player, () => null)
  void syncGlobalKey($).catch(() => undefined)
}

/** Stops the reply being read, whichever session started it, if it is still speaking. */
async function stopReading($: Host & StoreHost & StateDollar): Promise<void> {
  session.stops++
  await endPlayer($)
  const { ids, version } = await readingJobs($)
  if (ids.length === 0) return
  // Forget them only if no session recorded a newer job meanwhile; the stop below covers both.
  await $.store.delete(READING_KEY, { ifVersion: version })
  await stopIfLive($, ids)
}

/**
 * Sends `text` to SayIt and follows it, unless auto-read is off, a prompt overtakes it, or a later
 * start does (a reply landing on a replay press, a second press). `force` reads it with auto-read
 * off: a replay press.
 */
/** The reply as it should sound (speech.ts); the dictionary left out if its files cannot be read. */
async function spokenForm($: unknown, text: string): Promise<string> {
  try {
    return toSpeech(text, await lexiconFor($ as DictionaryHost, text))
  } catch {
    return toSpeech(text, await lexiconFor(NO_FILES, text))
  }
}
const NO_FILES: DictionaryHost = {
  plugin: { root: '' },
  env: { get: async () => undefined },
  fs: { read: async () => undefined, write: async () => undefined, exists: async () => false, rename: async () => undefined },
}

async function readAloud(
  $: Host & StoreHost & ToastHost & FsHost & ClockHost & StateDollar,
  text: string,
  force = false,
): Promise<void> {
  const localAtStart = session.promptCount
  const micAtStart = session.micOpens
  const [isOn, seqAtStart, rate] = await Promise.all([isAutoReadOn($), promptSeq($), chosenRate($)])
  await update($, autoRead, () => isOn)
  // A reply that lands before this load's session start has looked (a reload at a turn's end, as
  // an update does): look now, or the panel is unknown and the Mac voice reads in its place.
  if (!voiceLooked) {
    const found = await findVoice($ as unknown as VoiceHost)
    await update($, hasSayIt, () => found !== undefined)
  }
  if ((!isOn && !force) || !(await read($, hasSayIt))) return ev($, `read: skipped, ${isOn || force ? 'no voice' : 'auto-read off'} ${gist(text)}`)
  if (force && voice === 'panel' && waitingReply() !== undefined) {
    // The reply waits in the panel already: opening the panel plays it.
    // Opened beside the session; its voice needs the one click there (a page can't start it).
    await say($, (await showPanel($ as unknown as PanelFindHost)) ? PANEL_WAITING : PANEL_FROM_ARTIFACTS, 'waiting')
    return ev($, 'read: ▶ while the panel reply waits')
  }
  if (!force && !(await isOnScreen($))) return ev($, `read: kept for ▶, not on screen ${gist(text)}`) // another session is in front: ▶ still plays it here
  if (!force && (await micInUse($ as unknown as Parameters<typeof micInUse>[0]))) {
    // Someone is dictating or on a call: talking now would be recorded. ▶ and ⌃⌥P still play it.
    await holdForMic($ as unknown as Parameters<typeof holdForMic>[0])
    return ev($, `read: kept for ▶, the mic is in use ${gist(text)}`)
  }
  await clearWaiting($ as unknown as Parameters<typeof clearWaiting>[0]) // it plays now: nothing waits any more
  ev($, `read: ${force ? 'asked' : 'auto'}, ${voice ?? '?'} voice ${gist(text)}`)
  await unsay($, 'reply') // a one-off note has had its reply's time
  if (hasPanel()) void lookAtPane($ as unknown as PanelFindHost).catch(() => undefined) // the ▤'s colour, kept honest
  // Read as speech, once, here: re-speaks slice what SayIt says it spoke, already rewritten.
  const asWritten = toReadable(text)
  text = await spokenForm($, text)
  rememberWritten(text, asWritten)
  void offerSayIt($ as unknown as Parameters<typeof offerSayIt>[0]).catch(() => undefined)
  void offerReadAlong($ as unknown as Parameters<typeof offerReadAlong>[0]).catch(() => undefined)
  if (session.promptCount !== localAtStart) return // overtaken before SayIt heard of it
  if (!force && !(await isAutoReadOn($))) return ev($, `read: dropped, auto-read went off ${gist(text)}`)
  const start = ++session.starts // only a start that will speak overtakes one waiting its turn
  session.startingRead = start
  void watchMic($ as unknown as MicHost, !force).catch(() => undefined)
  try {
    await startReading($, text, rate, start, localAtStart, seqAtStart, force, micAtStart)
  } finally {
    if (session.startingRead === start) session.startingRead = undefined
    unwatchMicIfIdle() // nothing came of it
  }
}

async function startReading(
  $: Host & StoreHost & ToastHost & FsHost & ClockHost & StateDollar,
  text: string,
  rate: number | undefined,
  start: number,
  localAtStart: number,
  seqAtStart: number | undefined,
  force: boolean,
  micAtStart: number,
): Promise<void> {

  let job
  try {
    // A newer reply or replay sent meanwhile wins: this one is dropped before SayIt hears of it.
    const taken = await inLine(async () => {
      if (session.starts !== start) return OVERTAKEN
      const job = await speakOrFallBack($ as unknown as Parameters<typeof speakOrFallBack>[0], text, rate)
      if (job) session.taken = { id: job.id, title: job.title, rate: rate ?? 1, offset: 0, charOffset: 0, seq: ++session.takenSeq }
      return job
    })
    if (taken === OVERTAKEN) return
    job = taken
  } catch (err) {
    // The CLI could not start, or SayIt took too long. Only a missing CLI changes the chip.
    if (err instanceof SayItNotRunning) {
      sayItSeen = 'off'
      await showVoice($ as unknown as StateDollar)
      await followIfOrphaned($)
      return
    }
    if (err instanceof PanelNotArmed) {
      // Overtaken while it was written (a prompt, a newer reply): taken back, nothing waits.
      if (session.promptCount !== localAtStart || session.starts !== start) {
        await forgetReply($ as unknown as PanelHost, err.job.id).catch(() => undefined)
        return
      }
      // Written, but no panel listens now: it waits there, and plays once the panel is opened.
      await holdForPanel($ as unknown as PanelDollar, err.job, rate ?? 1)
      return
    }
    if (err instanceof ArtifactsError) {
      ev($, `voice: SpeakIt Panel unreachable (${err.code ?? err.message})`)
      needsVoice = true // the next reply looks for a voice again
      await say($ as unknown as StateDollar, PANEL_FAILED)
      await followIfOrphaned($)
      return
    }
    const found = await findVoice($ as unknown as VoiceHost)
    if (found === undefined) {
      await update($, hasSayIt, () => false)
      await say($ as unknown as StateDollar, GET_SAYIT)
    } else if (found === 'mac' && !macVoiceFailed) {
      macVoiceFailed = true // once a session: each reply after tries again, quietly
      await say($ as unknown as StateDollar, MAC_VOICE_FAILED)
    }
    await followIfOrphaned($) // a re-speak this start dropped from the line left a reading unfollowed
    return
  }
  if (job === undefined) {
    // SayIt refused, e.g. nothing left after its own markdown cleanup.
    await followIfOrphaned($)
    return
  }

  // Remembered first, so a prompt or the switch from now on stops it (as respeakFrom does).
  await rememberJob($, job.id)
  // Overtaken while SayIt started: by a prompt in any session, the switch going off, or a later start.
  const [stillOn, seqNow] = await Promise.all([isAutoReadOn($), promptSeq($)])
  const overtaken = () =>
    session.promptCount !== localAtStart || seqNow !== seqAtStart || (!stillOn && !force) || session.starts !== start
  if (overtaken()) {
    await stopIfLive($, [job.id])
    return
  }
  // The mic opened while SayIt started: the reading waits, as for one opened while it plays.
  const isMicOpened = session.micOpens !== micAtStart
  await beginFollowing($, job, rate ?? 1, !isMicOpened && session.pauseOnPlay === start)
  if (isMicOpened) void pauseForMic($ as unknown as MicHost, 'an app as the reading started').catch(() => undefined)
  if (voice === 'panel') void checkPickup($ as unknown as PanelDollar, job, rate ?? 1).catch(() => undefined)
}

/** A new reading begins: it overtakes any follower or re-speak of the last one, and is followed. */
async function beginFollowing($: Host & StoreHost & StateDollar & ClockHost, job: { id: string; title?: string }, rate: number, pauseAtStart = false): Promise<void> {
  session.generation++
  session.offset = 0
  session.charOffset = 0
  session.reply = undefined
  session.pendingRate = undefined
  session.rateOnResume = undefined
  session.respeakOnResume = false
  session.respeaking = undefined
  session.seekAfter = undefined
  // The key was pressed while this start was on its way: it pauses the reading as it begins.
  session.pauseGen = pauseAtStart ? session.generation : undefined
  session.pauseOnPlay = undefined
  await update($, idleShown, (cur): Idle => ({ ...cur, rate }))
  // Kept now, while the turn's hook still waits: a reload at turn end retires this `$` (and so the
  // follower) once that hook returns, and the next load picks the job up from here.
  await update($, following, (): Following => ({ id: job.id, title: job.title, rate, offset: 0, charOffset: 0 }))
  void followPlayback($, job, rate).catch(() => undefined)
}

const OVERTAKEN = Symbol('overtaken')

/** The word spoken at reply time `t`: its start in the reply's text and time. */
function wordIn(t: number): { char: number; time: number } | undefined {
  const p = session.playback
  if (p && session.offset > 0 && t >= session.offset) {
    const s = wordAt(p, t - session.offset)
    return { char: session.charOffset + s.char, time: session.offset + s.time }
  }
  return session.reply && wordAt(session.reply, t)
}

/**
 * Speaks the reply again from the sentence at reply time `t`, at `rate`, in place of the job
 * playing now. SayIt has no live speed change, and cannot seek into audio it no longer holds,
 * so both mean a new job. A paused player stays paused.
 *
 * False when no new job took over: nothing to re-speak, or SayIt said no (the job playing now
 * goes on, followed again).
 */
async function respeakFrom($: Host & StoreHost & ClockHost & StateDollar, t: number, rate: number): Promise<boolean> {
  // Seeks are held from the first step on (seekTo): one made while this looks things up becomes
  // where it speaks from, and one made later waits until SayIt has answered.
  const holding = session.generation
  const startsAtStart = session.starts // before any await: a reply started from here on wins
  session.respeaking = holding
  const letGo = () => {
    if (session.respeaking === holding && session.generation === holding) session.respeaking = undefined
  }
  const cur = await read($, player)
  const seqAtStart = await promptSeq($)
  if (session.generation !== holding) return true // ■, a reply or another re-speak came first: it decides
  if (session.seekAfter !== undefined) {
    t = session.seekAfter
    session.seekAfter = undefined
  }
  const reply = session.reply
  const at = wordIn(t)
  const text = reply && at ? reply.text.slice(at.char) : ''
  if (!reply || !at || !cur || text.trim() === '') {
    letGo()
    return false
  }
  let was: { id?: string; title?: string; rate: number; offset: number; charOffset: number } = { id: session.watching, title: session.title, rate: session.audioRate, offset: session.offset, charOffset: session.charOffset }
  const takenAtStart = session.takenSeq
  const generation = ++session.generation // overtakes the follower of the job playing now
  // Until this re-speak's reading is followed, a seek waits for it (seekTo): where it lands
  // depends on which job SayIt took.
  session.respeaking = generation
  const stopsAtStart = session.stops
  const localAtStart = session.promptCount
  /** The seek held meanwhile, if this re-speak still leads; seeks from now on go straight through. */
  const takeSought = (): number | undefined => {
    if (generation !== session.generation) return undefined
    const sought = session.seekAfter
    session.seekAfter = undefined
    session.respeaking = undefined
    return sought
  }
  try {
    // A newer reply sent meanwhile wins: this re-speak is dropped before SayIt hears of it.
    const job = await inLine(async () => {
      if (session.starts !== startsAtStart) return OVERTAKEN
      const taken = await speak($, text, rate).catch(() => undefined)
      if (taken) {
        const t = { id: taken.id, title: taken.title, rate, offset: at.time, charOffset: at.char, reply }
        session.taken = { ...t, seq: ++session.takenSeq }
      }
      return taken
    })
    if (job === OVERTAKEN) return true
    // SayIt took an earlier start while this one waited its turn: that job is what plays now.
    const latest = session.taken
    if (job === undefined && latest && latest.seq > takenAtStart) was = latest
    if (job !== undefined && session.stops === stopsAtStart && session.promptCount === localAtStart) {
      // Kept at once: a reload from here on finds this job (adoptFollowing), though this load's
      // checks below may no longer get to follow it.
      await update($, following, (): Following => ({ id: job.id, title: job.title, rate, offset: at.time, charOffset: at.char, reply }))
    }
    if (job === undefined) {
      // SayIt said no: the job playing now goes on, so follow it again, at its real speed.
      if (generation === session.generation && was.id !== undefined) {
        const sought = takeSought()
        session.pendingRate = undefined
        if (was.id !== session.watching) {
          // The job SayIt took while this one waited is what plays: it is the one followed now.
          session.watching = was.id
          session.title = was.title
          session.audioRate = was.rate
          session.playback = undefined
        }
        session.offset = was.offset
        session.charOffset = was.charOffset
        // Sought before the part that job holds: that part is re-spoken after all.
        if (sought !== undefined && sought < was.offset - 0.05) {
          session.respeaking = session.generation // seeks wait on through the retry's first steps
          return await respeakFrom($, sought, was.rate)
        }
        session.generation++
        // Where the clock had counted to on the job that goes on, or where it was sought to; its
        // next report corrects any drift.
        const now = (await read($, player)) ?? cur
        let at = await position($, now)
        if (sought !== undefined) {
          const target = heldTarget(sought - was.offset)
          await control($, 'seek', target)
          at = was.offset + target
          session.soughtOnRefusal = true // ▶ shows this time, not the paused one
        }
        void followPlayback($, { id: was.id, title: was.title }, was.rate, now.state === 'paused', at).catch(() => undefined)
        return false
      }
      return true // overtaken meanwhile (■, a newer re-speak or reply): that one decides
    }
    await rememberJob($, job.id) // first, so a prompt from now on stops it
    if (session.stops !== stopsAtStart || session.promptCount !== localAtStart || (await promptSeq($)) !== seqAtStart) {
      await stopIfLive($, [job.id]) // ■ or a prompt came while SayIt started it
      return true
    }
    if (generation !== session.generation) return true // a newer re-speak or reply took over; it speaks
    // Read again: a pause pressed while SayIt started the job holds for it too.
    const isPaused = (await read($, player))?.state === 'paused'
    if (isPaused) await control($, 'pause')
    // ■ or a newer start while that pause went out: the player stays down (stopReading stopped the job).
    if (generation !== session.generation || session.stops !== stopsAtStart) return true
    const sought = takeSought() // the last await is behind: from here the job is known
    session.watching = job.id
    session.title = job.title
    session.audioRate = rate
    session.playback = undefined
    session.offset = at.time
    session.charOffset = at.char
    if (sought !== undefined) {
      // Sought while SayIt answered: speak from there instead, in place of the job just started.
      // It is the job playing now, so a refusal goes on with it.
      const before = session.generation
      session.respeaking = before // seeks wait on through the retry's first steps
      if (await respeakFrom($, sought, rate)) return true
      if (session.generation !== before) return false // refused: the job just started is followed
      // Nothing to speak from there: follow the job just started after all.
    }
    void followPlayback($, job, rate, isPaused).catch(() => undefined)
    return true
  } finally {
    if (session.respeaking === generation) {
      // Held for this re-speak, which ended without following anything: let it go with it.
      session.respeaking = undefined
      session.seekAfter = undefined
    }
    if (generation === session.generation) session.pendingRate = undefined
  }
}

/** Applies a chosen speed: saved for later replies, and the rest of this one re-spoken at it. */
async function applyRate($: Host & StoreHost & ClockHost & StateDollar, rate: number): Promise<void> {
  await $.store.set(RATE_KEY, rate)
  await update($, idleShown, (cur): Idle => ({ ...cur, rate })) // what the idle player then shows
  const cur = await read($, player)
  if (voice === 'panel') {
    // The panel's voice changes speed as it plays: no re-speak, a command.
    session.pendingRate = undefined
    session.rateOnResume = undefined
    if (cur && (await panelControl($ as unknown as PanelHost, 'rate', rate))) session.audioRate = rate
    if (cur) await update($, player, (p): Player => p && { ...p, rate: session.audioRate })
    return
  }
  if (!cur || !session.reply || Math.abs(rate - session.audioRate) < 0.01) {
    // Nothing known to re-speak yet, or back at the speed it plays at: the next reply gets it,
    // and a speed chosen earlier in this pause is let go.
    session.pendingRate = undefined
    session.rateOnResume = undefined
    if (cur) await update($, player, (p): Player => p && { ...p, rate: session.audioRate })
    return
  }
  if (cur.state === 'paused') {
    // Paused, a speed only waits for ▶: SayIt would start a new reading at once, and a pause sent
    // while it prepares is lost, so it played by surprise. ▶ re-speaks from this word at it.
    session.rateOnResume = rate
    session.pendingRate = undefined // settled: the label now shows rateOnResume
    return
  }
  session.rateOnResume = undefined
  await respeakFrom($, await position($, cur), rate)
}

/** A click on the speed: shows the next speed at once, and applies it once the clicks stop. */
async function chooseRate($: Host & StoreHost & ClockHost & StateDollar): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  const rate = nextRate(session.pendingRate ?? cur.rate, voice === 'panel' ? PANEL_RATES : undefined)
  session.pendingRate = rate
  await update($, player, (p): Player => p && { ...p, rate })
  const click = ++session.rateClicks
  // Not awaited: the press returns at once, and the next click may come before this settles.
  void (async () => {
    await wait($, RATE_SETTLE_MS)
    if (click === session.rateClicks && session.pendingRate === rate) await applyRate($, rate)
  })().catch(() => undefined)
}

/** Idle, a speed click sets the speed the next reply (or ▶) starts at. */
async function chooseIdleRate($: StoreHost & StateDollar): Promise<void> {
  const rate = nextRate((await chosenRate($)) ?? 1, voice === 'panel' ? PANEL_RATES : undefined)
  await $.store.set(RATE_KEY, rate)
  await update($, idleShown, (cur): Idle => ({ ...cur, rate }))
}

/** Where a seek to `local` seconds into the job playing now can land: short of audio not made yet. */
function heldTarget(local: number): number {
  const p = session.playback
  const t = Math.max(0, local)
  return p && p.generated > 0 ? Math.min(t, Math.max(0, p.generated - 0.25)) : t
}

// ── The ⌃⌥P key ───────────────────────────────────────────────────────────────────────────────
// A small helper (helper/keys.swift, built into helper/speakit-helper) holds the key while Claude is the app
// in front and prints `press` on each press. The session on screen starts it (its bar says so);
// a newer helper retires the last one, so the key acts on the session you are looking at.

// ── The voice ───────────────────────────────────────────────────────────────────────────────
// SayIt when it is installed; else the Mac's own voices, through the mod's helper.

const MAC_VOICE_KEY = 'askedSayIt' // shared: when SpeakIt last offered SayIt, or 'never' once told not to
const ASK_EVERY_MS = 24 * 60 * 60 * 1000 // at most once a day, across sessions
const ASK_SAYIT = 'SpeakIt is reading with the Mac’s built-in voice, which sounds robotic. SayIt gives it a natural voice, free and fully local. Get SayIt?'
const GET_IT = 'Get SayIt'
const ASK_PANEL = 'SayIt isn’t installed. Hear replies in a Claude voice in a SpeakIt Panel?'
const SET_UP = 'Set up'
const NOT_NOW = 'Not now'
const NEVER = 'Don’t ask again'
const MAC_VOICE_FAILED = 'Mac voice failed: see voice.log'
let voice: 'sayit' | 'panel' | 'mac' | undefined
let macVoiceFailed = false
let needsVoice = false // the panel failed: the next reply looks for a voice again
let voiceLooked = false // this load has looked for a voice (and the panel) once
const PANEL_FAILED = 'SpeakIt Panel unreachable: reply skipped'
const PANEL_BUSY = 'Claude’s voice is busy: try again soon'


const helperPath = ($: { plugin: { root: string } }) => `${$.plugin.root}/helper/speakit-helper`

type VoiceHost = FsHost & StateDollar & { plugin: { root: string }; env: { get: (name: string) => Promise<string | undefined> } }
type PanelFindHost = Parameters<typeof findPanel>[0] & ConnectHost
type ConnectHost = { mcp: { connect: (server: string) => Promise<{ isConnected: boolean }> } }

/**
 * Picks the voice to read with, and points the SayIt commands at it; undefined when there is none.
 * SayIt first; then the user's SpeakIt Panel, where the artifact tools are connected; then the Mac.
 */
async function findVoice($: VoiceHost): Promise<'sayit' | 'panel' | 'mac' | undefined> {
  const [installed, hasHelper, hidden] = await Promise.all([
    $.fs.exists(SAYIT_CLI).catch(() => true), // unsure: keep to SayIt, as before
    $.fs.exists(helperPath($)).catch(() => false),
    $.env.get('SPEAKIT_NO_SAYIT').then(v => v === '1', () => false), // for trying the other voices
  ])
  const hasSayIt = installed && !hidden
  sayItInstalled = hasSayIt
  hasMacVoice = hasHelper
  // The panel is looked for with every voice: under SayIt it reads along (and the band links to it).
  const connected = await artifactsConnected($ as unknown as ConnectHost)
  const panel = connected ? await findPanel($ as unknown as PanelFindHost).catch(() => null) : null
  const slug = panel?.slug
  usePanel(slug)
  // The button: the panel's link; set-up only when the lookup worked and found none.
  await update($, panelLink, () => (panel === undefined ? '' : panel ? panel.url || panel.slug : null))
  lookedUp = panel !== null
  voice = hasSayIt ? 'sayit' : slug !== undefined ? 'panel' : hasHelper ? 'mac' : undefined
  useVoice(voice === 'mac' ? [helperPath($), 'voice'] : voice === 'panel' ? [PANEL] : [SAYIT_CLI])
  needsVoice = false
  voiceLooked = true
  await showVoice($)
  return voice
}

async function artifactsConnected($: ConnectHost): Promise<boolean> {
  return $.mcp.connect(ARTIFACTS).then(r => r.isConnected === true, () => false)
}

const PANEL_HOWTO = 'Open SpeakIt Panel beside your session and press Start listening'
const PANEL_SHOWN = 'Panel ready: press Start listening'
const PANEL_SHOWN_READ_ALONG = 'Panel ready: it reads along with SayIt'
const PANEL_FROM_ARTIFACTS = 'Open SpeakIt Panel from Artifacts'
const VIEW = 'ccd_view' // the desktop app's own panes

/**
 * Shows the Artifacts pane beside the session, where the panel opens: never a browser tab, where
 * its voice would also run. False where the desktop app's panes aren't reachable.
 */
async function showPanel($: PanelFindHost): Promise<boolean> {
  let unpublished = false
  const show = async () => {
    const t0 = Date.now()
    const r = (await $.mcp.call(VIEW, 'show_pane', { pane: 'artifact' }).catch(() => undefined)) as
      | { isError?: boolean; content?: { text?: string }[] }
      | undefined
    if (r === undefined) {
      ev($, `panel: show_pane no answer ${Date.now() - t0}ms`)
      return false
    }
    if (r.isError !== true) {
      ev($, `panel: show_pane ok ${Date.now() - t0}ms`)
      return true
    }
    unpublished = /hasn.t published/i.test((r.content ?? []).map(c => c.text ?? '').join(''))
    ev($, `panel: show_pane refused ${Date.now() - t0}ms${unpublished ? ' (not published in this session)' : ''}`)
    return false
  }
  let shown = await show()
  // The pane lists only what this session published: a panel made in an earlier session is
  // published here once (the same page), then shown. Only for that refusal, and done once it works.
  if (!shown && unpublished && !publishedHere && hasPanel()) {
    const tp = Date.now()
    if (await ensurePanelCurrent($, true).catch(() => false)) {
      publishedHere = true
      ev($, `panel: published in this session, for the pane ${Date.now() - tp}ms`)
      shown = await show()
    }
  }
  if (shown) await update($ as unknown as StateDollar, paneOpen, () => true)
  return shown
}
// Whether this load has published the panel for the Artifacts pane, so it's done once.
let publishedHere = false

/** Looks whether the Artifacts pane is open beside the session; undefined if the app can't say. */
async function lookAtPane($: PanelFindHost): Promise<boolean | undefined> {
  const t0 = Date.now()
  const r = await $.mcp.call(VIEW, 'get_layout', {}).catch(() => undefined)
  if (Date.now() - t0 > 400) ev($, `panel: get_layout slow ${Date.now() - t0}ms`)
  if (r === undefined || (r as { isError?: boolean }).isError === true) return undefined
  const text = ((r as { content?: { type: string; text?: string }[] }).content ?? []).map(c => c.text ?? '').join('')
  try {
    const layout = JSON.parse(text) as { open_panes?: string[]; panes_hidden?: boolean }
    const open = (layout.open_panes ?? []).includes('artifact') && layout.panes_hidden !== true
    await update($ as unknown as StateDollar, paneOpen, () => open)
    return open
  } catch {
    return undefined
  }
}

/** The band's ▤: the panel beside the session, set up first when there is none. */
async function openPanel($: PanelFindHost & ToastHost): Promise<void> {
  if (!hasPanel() && (await read($ as unknown as StateDollar, panelLink)) === '') return setUpPanel($, voice === 'sayit' ? READ_ALONG_HOWTO : PANEL_HOWTO)
  // A toggle: open beside the session, or closed when it is open already. The ▤ answers the press
  // at once from what it last saw (the pane watcher keeps that fresh); the app call follows.
  // Before the first send the app draws no side pane (the empty New session screen), though it
  // answers show_pane with ok: the press is kept, and the panel opens as the prompt goes out.
  if (openOnSend) {
    openOnSend = false
    ev($, 'panel: press, open-on-send let go')
    return unsay($ as unknown as StateDollar, 'reply')
  }
  if (await isDraft($ as unknown as Parameters<typeof isDraft>[0])) {
    openOnSend = true
    ev($, 'panel: press before the first send, opens on send')
    await update($ as unknown as StateDollar, paneOpen, () => false)
    return say($ as unknown as StateDollar, PANEL_ON_SEND)
  }
  const t0 = Date.now()
  const wasOpen = await read($ as unknown as StateDollar, paneOpen)
  await update($ as unknown as StateDollar, paneOpen, () => !wasOpen)
  ev($, `panel: press, ▤ was ${wasOpen ? 'open' : 'closed'}`)
  if (wasOpen) {
    await $.mcp.call(VIEW, 'close_pane', { pane: 'artifact' }).catch(() => undefined)
    ev($, `panel: pane closed ${Date.now() - t0}ms`)
    return
  }
  const shown = await showPanel($ as unknown as PanelFindHost)
  ev($, `panel: ${shown ? 'shown' : 'not shown'} ${Date.now() - t0}ms after press`)
  if (!shown) {
    await update($ as unknown as StateDollar, paneOpen, () => false)
    await say($ as unknown as StateDollar, PANEL_FROM_ARTIFACTS)
  }
}
const PANEL_SETUP_FAILED = 'Panel setup failed: try /speakit panel'
const PANEL_ON_SEND = 'SpeakIt Panel opens when you send your first message'

// ▤ pressed on the empty New session screen: open the panel once the first prompt is sent.
let openOnSend = false

/** True on the empty New session screen: nothing sent here yet and no transcript (not a resume). */
async function isDraft($: { session: { messages: (args: { last: number }) => Promise<unknown> } }): Promise<boolean> {
  if (session.promptCount > 0) return false
  const got = await $.session.messages({ last: 1 }).catch(() => undefined)
  return Array.isArray(got) && got.length === 0
}

/** The first prompt went out with ▤ pressed before it: the session's view is there now, so show. */
async function openAfterSend($: PanelFindHost & ClockHost): Promise<void> {
  const t0 = Date.now()
  for (const delay of [600, 2_000]) {
    await wait($ as unknown as ClockHost, delay) // the app swaps the empty screen for the session's view
    if (await showPanel($).catch(() => false)) {
      ev($, `panel: opened on send ${Date.now() - t0}ms`)
      return unsay($ as unknown as StateDollar, 'reply')
    }
  }
  ev($, `panel: open on send failed ${Date.now() - t0}ms`)
  await say($ as unknown as StateDollar, PANEL_FROM_ARTIFACTS)
}

// The startup publish, retried: a fresh session's first calls can be refused while the app is
// still checking its folder ("The working directory no longer leads where it did…").
let publishing: Promise<boolean> | undefined
function publishForPane($: PanelFindHost & ClockHost, why: string): Promise<boolean> {
  if (publishedHere) return Promise.resolve(true)
  publishing ??= (async () => {
    const t0 = Date.now()
    for (const [i, delay] of [0, 3_000, 10_000].entries()) {
      if (delay > 0) await wait($ as unknown as ClockHost, delay)
      if (publishedHere) return true // a press published it meanwhile
      try {
        const done = await ensurePanelCurrent($, true)
        if (done) publishedHere = true
        ev($, `panel: ${why} publish ${done ? 'ok' : 'skipped'} ${Date.now() - t0}ms (try ${i + 1})`)
        return done
      } catch (err) {
        ev($, `panel: ${why} publish failed try ${i + 1} after ${Date.now() - t0}ms: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    return false
  })().finally(() => {
    publishing = undefined
  })
  return publishing
}

/** Sets up the panel, and has the next reply read there. Answers the link, said as a toast. */
async function setUpPanel($: PanelFindHost & ToastHost, howto = PANEL_HOWTO): Promise<void> {
  // One made elsewhere since this session looked is taken, not made again.
  const made = await findPanel($).then(
    found => found ?? createPanel($),
    () => undefined,
  ).catch(() => undefined)
  if (made === undefined) return say($ as unknown as StateDollar, PANEL_SETUP_FAILED)
  ev($, 'panel: set up')
  await update($ as unknown as StateDollar, panelLink, () => made.url)
  needsVoice = true
  usePanel(made.slug)
  await showVoice($ as unknown as StateDollar) // the panel may now be the voice
  const reading = howto === READ_ALONG_HOWTO
  const shown = await showPanel($ as unknown as PanelFindHost)
  await say($ as unknown as StateDollar, !shown ? PANEL_FROM_ARTIFACTS : reading ? PANEL_SHOWN_READ_ALONG : PANEL_SHOWN)
}

const READ_ALONG_KEY = 'askedPanel' // shared: when SpeakIt last offered SayIt users the panel, or 'never'
const ASK_READ_ALONG = 'Read replies along in a SpeakIt Panel? SayIt keeps reading them aloud.'
const READ_ALONG_HOWTO = 'Open SpeakIt Panel beside your session to read along'

/**
 * With SayIt, a reading offers the panel to read along in: once a session, at most once a day,
 * never again once told so. Only where the artifact tools are (the desktop app).
 */
async function offerReadAlong($: StoreHost & AskHost & PanelFindHost & ToastHost): Promise<void> {
  if (voice !== 'sayit' || hasPanel() || !lookedUp || session.offeredPanel) return
  session.offeredPanel = true
  if (!(await artifactsConnected($))) return
  const last = await $.store.get(READ_ALONG_KEY)
  if (last === 'never' || (typeof last === 'number' && Date.now() - last < ASK_EVERY_MS)) return
  await $.store.set(READ_ALONG_KEY, Date.now())
  const answer = await $.ui.ask(ASK_READ_ALONG, { header: 'SpeakIt Panel', options: [SET_UP, NOT_NOW, NEVER] }).catch(() => NOT_NOW)
  if (answer === NEVER) await $.store.set(READ_ALONG_KEY, 'never')
  else if (answer === SET_UP) await setUpPanel($, READ_ALONG_HOWTO)
}

/**
 * `/speakit`, `/speakit show`, `/speakit hide`: the player above the prompt, in this session only.
 * Hiding it changes nothing about what is read aloud.
 */
async function playerTo($: StateDollar, want: 'toggle' | 'show' | 'hide'): Promise<string> {
  const wasHidden = await read($, playerHidden)
  const hide = want === 'toggle' ? !wasHidden : want === 'hide'
  if (hide === wasHidden) return hide ? 'The SpeakIt player is already hidden. /speakit show brings it back.' : 'The SpeakIt player is already showing, above the prompt.'
  if (hide) await unsay($, 'reply') // hidden means hidden: only what is said from now on shows
  await update($, playerHidden, () => hide)
  ev($ as unknown as Parameters<typeof ev>[0], `player: ${hide ? 'hidden' : 'shown'}`)
  return hide ? 'SpeakIt player hidden in this session. /speakit brings it back.' : 'SpeakIt player shown.'
}
const PANEL_NEEDS_TOOLS = 'SpeakIt Panel needs the claude-artifacts tools, which aren’t connected in this session.'

/** The auto-read switch, for every session. */
async function setAutoRead($: StoreHost & StateDollar, isOn: boolean): Promise<void> {
  await $.store.set(AUTO_READ_KEY, isOn)
  await update($, autoRead, () => isOn)
}

/** `/speakit auto`: replies are read aloud from the next one. */
async function readAll($: Host & StoreHost & StateDollar): Promise<string> {
  await setAutoRead($, true)
  // Look for a voice only when none is known: looking again would let go of a stand-in mid-reply.
  let found = voiceLooked && (await read($, hasSayIt))
  if (!found) {
    found = (await findVoice($ as unknown as VoiceHost)) !== undefined
    await update($, hasSayIt, () => found)
  }
  return found ? 'SpeakIt reads every reply aloud, starting with the next one.' : `Reading aloud is on, but there is no voice yet. ${GET_SAYIT}`
}

/** `/speakit quiet`: silent now, and until `/speakit auto` (or the switch on the player). */
async function goQuiet($: Host & StoreHost & StateDollar & NotifyHost): Promise<string> {
  await setAutoRead($, false) // first, so a reply landing now isn't started after the stop
  session.starts++ // a reading still on its way to the voice is overtaken too, one asked for with ▶ as well
  await clearWaiting($)
  await stopReading($)
  return 'SpeakIt is quiet. /speakit auto reads replies aloud again.'
}

/** `/speakit panel`: the link to the user's panel, made first when they have none. */
async function panelCommand($: PanelFindHost): Promise<string> {
  if (!(await artifactsConnected($))) return PANEL_NEEDS_TOOLS
  // Before the first send there is no side pane to draw in: kept for when the prompt goes out.
  if (hasPanel() && (await isDraft($ as unknown as Parameters<typeof isDraft>[0]))) {
    openOnSend = true
    await say($ as unknown as StateDollar, PANEL_ON_SEND)
    return `${PANEL_ON_SEND}.`
  }
  const found = await findPanel($).then(
    f => f ?? createPanel($),
    () => undefined,
  ).catch(() => undefined)
  if (found === undefined) return PANEL_SETUP_FAILED
  await update($ as unknown as StateDollar, panelLink, () => found.url)
  if (voice !== 'sayit') needsVoice = true // the next reply reads there
  usePanel(found.slug)
  await showVoice($ as unknown as StateDollar) // the panel may now be the voice
  const shown = await showPanel($ as unknown as PanelFindHost)
  // Command output, not the band: room for the whole sentence.
  const where = shown ? 'SpeakIt Panel is in the Artifacts pane beside your session' : 'Open SpeakIt Panel from the Artifacts pane beside your session'
  if (voice === 'sayit') return `${where}. It reads along with SayIt.`
  return `${where}. Press Start listening there; replies are read there while SayIt isn’t installed.`
}

let sayItDown = false // a reading found SayIt not running: the stand-in reads, and each reading tries SayIt first
let sayItInstalled = true
let hasMacVoice = false
let sayItSeen: 'on' | 'off' = 'on' // as last seen: at session start, each reading, and a click on SayIt's head
const SAYIT_APP = 'sh.sayit.mac'
const SAYIT_STARTING = 'Starting SayIt…'
const SAYIT_NO_START = 'SayIt didn’t start: open it from Applications'

/**
 * Draws SayIt's state and the voice that reads the next reply. Each reading tries SayIt first,
 * so while SayIt answers it is the voice; else the panel (Claude's voice), else the Mac's.
 */
async function showVoice($: StateDollar): Promise<void> {
  const sayIt: VoiceShown['sayIt'] = !sayItInstalled ? 'missing' : sayItSeen
  const speaker: VoiceShown['speaker'] = sayIt === 'on' ? 'SayIt' : hasPanel() ? 'Claude' : hasMacVoice ? 'Mac' : null
  const cur = await read($, voiceShown)
  if (cur.sayIt === sayIt && cur.speaker === speaker) return // unchanged: no redraw
  await update($, voiceShown, (): VoiceShown => ({ sayIt, speaker }))
}

/** Asks SayIt whether it is running, and draws the answer; true when it is. */
async function lookAtSayIt($: Host & StateDollar): Promise<boolean> {
  if (!sayItInstalled) return false
  const r = await $.process.run([SAYIT_CLI, 'service', 'status'], { timeoutMs: 3_000 }).catch(() => undefined)
  if (r?.exitCode === 0) sayItSeen = 'on'
  else if (r?.exitCode === VOICE_DID_NOT_START) sayItSeen = 'off'
  await showVoice($)
  if (sayItSeen === 'on') await unsay($, 'sayit') // "Starting…" or "didn't start" no longer applies
  return sayItSeen === 'on'
}

/**
 * Looks at SayIt every 10 s, so quitting or opening it shows on the band within seconds, not at the
 * next reply. One `sayit status` is about 30 ms. Ends when a newer load of the module takes over.
 */
async function watchSayIt($: Host & StateDollar & ClockHost): Promise<void> {
  const me = `${THIS_LOAD}:${++watchSeq}`
  await update($, sayItWatcher, () => me)
  for (;;) {
    await wait($, 10_000)
    if ((await read($, sayItWatcher)) !== me) return
    await lookAtSayIt($).catch(() => undefined) // one failed look doesn't end the watch
  }
}

/**
 * Looks at the Artifacts pane every 5 s, so closing the panel tab shows on the ▤ within seconds, not
 * at the next reply. Only the session on screen looks: with every open session asking, the app's
 * `get_layout` took 1-2 s and ▤'s own show_pane queued behind them. A session looks again as it
 * comes back on screen. Ends when a newer load takes over.
 */
async function watchPane($: PanelFindHost & ClockHost): Promise<void> {
  const me = `${THIS_LOAD}:${++watchSeq}`
  await update($ as unknown as StateDollar, paneWatcher, () => me)
  for (;;) {
    await wait($ as unknown as Host & ClockHost, 5_000)
    if ((await read($ as unknown as StateDollar, paneWatcher)) !== me) return
    if (hasPanel() && (await isOnScreen($ as unknown as StoreHost))) await lookAtPane($).catch(() => undefined)
  }
}

/** SayIt's head, pressed: starts SayIt if it isn't running, or, not installed, opens sayit.sh. */
async function startSayIt($: Host & StateDollar & ClockHost): Promise<void> {
  if (sayItInstalled && (await lookAtSayIt($))) return // on already: nothing to do
  if (!sayItInstalled) {
    ev($, 'sayit: opening sayit.sh')
    await $.process.run(['/usr/bin/open', SAYIT_SITE], { timeoutMs: 5_000 }).catch(() => undefined)
    return
  }
  ev($, 'sayit: starting it')
  await say($, SAYIT_STARTING, 'sayit') // until it answers
  await $.process.run(['/usr/bin/open', '-b', SAYIT_APP], { timeoutMs: 5_000 }).catch(() => undefined)
  void waitForSayIt($).catch(() => undefined) // a press's own time is short; SayIt may take seconds
}

/** Looks for SayIt once a second, up to 15 s, until it answers: the head turns teal then. */
async function waitForSayIt($: Host & StateDollar & ClockHost): Promise<void> {
  for (let i = 0; i < 15; i++) {
    if (await lookAtSayIt($)) return unsay($, 'sayit')
    await wait($, 1_000)
  }
  ev($, 'sayit: did not start')
  await unsay($, 'sayit')
  await say($, SAYIT_NO_START, 'sayit') // until SayIt answers, or its ×
}

/**
 * Speaks with the chosen voice. When SayIt is installed but not running, the Mac's voice takes
 * over and says why once. Each new reading tries SayIt first again, so opening SayIt brings it
 * back from the next reply on (a reading never switches engines mid-way).
 */
async function speakOrFallBack($: Host & ToastHost & FsHost & { plugin: { root: string } }, text: string, rate: number | undefined) {
  const helper = helperPath($)
  if (needsVoice) await findVoice($ as unknown as VoiceHost)
  if (sayItDown) useVoice([SAYIT_CLI])
  try {
    const job = await speak($, text, rate)
    if ((voice === 'sayit' || sayItDown) && sayItSeen !== 'on') {
      sayItSeen = 'on' // SayIt answered
      await showVoice($ as unknown as StateDollar)
    }
    if (sayItDown) {
      const was = voice
      ev($, `voice: SayIt is back, the ${was === 'panel' ? 'panel' : 'Mac voice'} stops`)
      // SayIt is back: hush the stand-in's last reading, if it is still talking.
      sayItDown = false
      voice = 'sayit'
      if (was === 'panel') await panelStop($ as unknown as PanelHost).catch(() => undefined)
      else await $.process.run([helper, 'voice', 'stop'], { timeoutMs: 5_000 }).catch(() => undefined)
    }
    return job
  } catch (err) {
    if (!(err instanceof SayItNotRunning)) throw err
    if (hasPanel()) {
      // A panel is set up: it stands in, in Claude's voice, before the Mac's.
      ev($, 'voice: SayIt not running, SpeakIt Panel reads')
      sayItDown = true
      voice = 'panel'
      useVoice([PANEL])
      sayItSeen = 'off'
      await showVoice($ as unknown as StateDollar)
      return speak($, text, rate)
    }
    if (!(await $.fs.exists(helper).catch(() => false))) throw err
    ev($, 'voice: SayIt not running, the Mac voice reads')
    sayItDown = true
    voice = 'mac'
    useVoice([helper, 'voice'])
    sayItSeen = 'off'
    await showVoice($ as unknown as StateDollar)
    return speak($, text, rate)
  }
}

const WAITING_NOTE = 'Your mic was in use, so the reply waits: press ⌃⌥P or ▶ to hear it'
const WAITING_KEY = 'reply-waiting' // the notification's key, so it can be taken back
let notifying: Promise<unknown> | undefined // the notification on its way: a cancel waits for it

type NotifyHost = {
  ui: {
    notify: (text: string, options: { title: string; key: string }) => Promise<unknown>
    cancelNotify: (key: string) => Promise<unknown>
  }
}

/** A reply held for the mic: the band says so, and a native notification reaches a person elsewhere. */
async function holdForMic($: StateDollar & NotifyHost, note = WAITING_NOTE): Promise<void> {
  await update($, waiting, () => true)
  notifying = $.ui.notify(note, { title: 'SpeakIt', key: WAITING_KEY }).catch(() => undefined)
}

// ── SpeakIt Panel: a reply waits for the panel ────────────────────────────────────────────────
// The panel deletes a reply's document as it starts speaking it, so a document still there means
// nobody heard it: a closed panel keeps running but its voice stays silent until it is opened.

const PANEL_NOTE = 'Click anywhere in SpeakIt Panel to hear it' // the Mac's notification, read away from the band
const PANEL_WAITING = 'Click anywhere in the panel to hear it'
const PICKUP_CHECK_MS = 6_000

/** The band's "reply waiting" note, pressed: the panel beside the session, where the click goes. */
async function showWaitingPanel($: PanelFindHost): Promise<void> {
  ev($, 'panel: waiting note pressed')
  if (!(await showPanel($).catch(() => false))) await say($ as unknown as StateDollar, PANEL_FROM_ARTIFACTS, 'waiting')
}
const WATCH_EVERY_MS = 5_000
const WATCH_FOR_MS = 10 * 60_000
let watchGen = 0

type PanelDollar = Host & StoreHost & StateDollar & ClockHost & NotifyHost & ToastHost

/** The reply waits for the panel: the band and a notification say so, and the panel is watched. */
async function holdForPanel($: PanelDollar, job: { id: string; title?: string }, rate: number): Promise<void> {
  ev($, 'read: kept for SpeakIt Panel, not listening')
  await rememberJob($, job.id) // so a prompt or ■ takes it back
  await holdForMic($, PANEL_NOTE)
  void say($, PANEL_WAITING, 'waiting').catch(() => undefined) // on the band until the reply plays or is let go
  void watchPanel($, job, rate).catch(() => undefined)
}

/**
 * While a reply waits, looks every 5 s, for at most 10 minutes, whether the panel took it. Once it
 * did, the band plays it. A new prompt, ■ or a newer reply ends the watch without another look.
 */
async function watchPanel($: PanelDollar, job: { id: string; title?: string }, rate: number): Promise<void> {
  const gen = ++watchGen
  const until = (await $.clock.now()) + WATCH_FOR_MS
  const isMine = () => gen === watchGen && waitingReply() === job.id
  // Taken back meanwhile (a prompt or ■ racing the hold) while no newer reply waits: the band goes.
  const letGo = async () => {
    if (gen === watchGen && waitingReply() === undefined) await clearWaiting($)
  }
  while (isMine()) {
    await wait($, WATCH_EVERY_MS)
    if (!isMine()) return letGo()
    if ((await $.clock.now()) > until) {
      // Given up: the panel would throw an answer this old away. Taken back, so ▶ sends it again.
      ev($, 'read: SpeakIt Panel not opened in 10 minutes, the waiting reply let go')
      await forgetReply($ as unknown as PanelHost, job.id).catch(() => undefined)
      await clearWaiting($)
      return
    }
    const taken = await pickedUp($ as unknown as PanelHost, job.id).catch(() => false)
    if (!isMine()) return letGo()
    if (taken) {
      await clearWaiting($)
      panelPlaying(job.id, await $.clock.now(), true)
      ev($, 'read: SpeakIt Panel took the waiting reply')
      await beginFollowing($, job, rate)
      return
    }
  }
}

/**
 * About 6 s after a reply went to a panel that looked live, reads it back. Still there: the panel
 * did not take it (closed a moment ago), so it waits; with Claude's voice busy, it is let go.
 */
async function checkPickup($: PanelDollar, job: { id: string; title?: string }, rate: number): Promise<void> {
  await wait($, PICKUP_CHECK_MS)
  if (currentReply() !== job.id) return
  const taken = await pickedUp($ as unknown as PanelHost, job.id).catch(() => true) // unsure: leave the player be
  if (currentReply() !== job.id) return
  if (taken) return panelConfirmed(job.id)
  const isMine = session.watching === job.id
  const isBusy = await panelBusy($ as unknown as PanelHost, job.id)
  if (currentReply() !== job.id) return // a prompt or ■ meanwhile took it back
  if (isBusy) {
    await say($ as unknown as StateDollar, PANEL_BUSY)
    await forgetReply($ as unknown as PanelHost, job.id).catch(() => undefined)
    if (isMine && session.watching === job.id) await endPlayer($)
    return
  }
  panelWaiting(job.id)
  if (isMine && session.watching === job.id) await endPlayer($)
  await holdForPanel($, job, rate)
}

/** The held reply is played or overtaken by a new prompt: the band's label and the notification go. */
async function clearWaiting($: StateDollar & NotifyHost): Promise<void> {
  void unsay($, 'waiting').catch(() => undefined)
  if (!(await read($, waiting))) return
  await update($, waiting, () => false)
  const sent = notifying
  notifying = undefined
  void (async () => {
    await sent
    await $.ui.cancelNotify(WAITING_KEY)
  })().catch(() => undefined)
}

/**
 * Whether an app is recording (dictation, a call), asked of the helper, which reads what macOS
 * shows as the menu bar's orange dot. Unsure (no helper, no answer) counts as not in use.
 */
async function micInUse($: { plugin: { root: string }; process: { run: (argv: string[], init: { timeoutMs: number }) => Promise<{ stdout?: string }> } }): Promise<boolean> {
  try {
    const r = await $.process.run([helperPath($), 'busy'], { timeoutMs: 2_000 })
    const busy = JSON.parse(r.stdout ?? '') as { mic?: boolean; output?: boolean; micApps?: string[]; outputApps?: string[] }
    ev($, `busy: mic ${busy.mic ? (busy.micApps ?? []).join(' ') || 'yes' : 'no'}, output ${busy.output ? (busy.outputApps ?? []).join(' ') || 'yes' : 'no'}`)
    return busy.mic === true
  } catch {
    return false
  }
}

// ── The mic, while a reply is read ───────────────────────────────────────────────────────────
// micInUse looks once, before a reply starts. From then until the player goes, the helper
// (mic.swift) says when any app turns the mic on, and the reading pauses at once: you began to
// dictate, or took a call. It never resumes by itself; ▶ or ⌃⌥P goes on, with the mic on or not.
type MicHost = Host & StoreHost & StateDollar & ClockHost & FsHost & { plugin: { root: string }; process: EngineInterface['process'] }
type MicWatch = { stream?: ReturnType<EngineInterface['process']['spawn']>; isStopped: boolean }
let micWatch: MicWatch | undefined
const MIC_RETRY_MS = 200
const MIC_TRIES = 35 // about 7 s: a panel takes that long to pick a reply up, and can't pause it before

/** Watches the mic until unwatchMicIfIdle. `isAuto`: nobody asked for this reading, so a mic on by now pauses it too. */
async function watchMic($: MicHost, isAuto: boolean): Promise<void> {
  if (micWatch) return
  const mine: MicWatch = { isStopped: false }
  micWatch = mine
  try {
    const helper = helperPath($)
    if (!(await $.fs.exists(helper)) || mine.isStopped) return
    mine.stream = $.process.spawn({ argv: [helper, 'mic'] })
    let rest = '' // a line the last read cut short
    for await (const { stream, text } of mine.stream) {
      if (mine.isStopped) return
      if (stream !== 'stdout') continue
      const lines = (rest + text).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const [word, ...apps] = line.trim().split(' ')
        if (word === 'on' || (word === 'ready' && apps[0] === 'on' && isAuto)) {
          session.micOpens++ // a reading still starting looks at this as it begins
          void pauseForMic($, word === 'on' ? apps.join(' ') : 'an app, just before').catch(() => undefined)
        }
      }
    }
  } finally {
    if (micWatch === mine) micWatch = undefined
  }
}

/** Ends the mic watch once no reply is playing, paused or on its way. */
function unwatchMicIfIdle(): void {
  if (!micWatch || session.watching !== undefined || session.startingRead !== undefined) return
  const w = micWatch
  micWatch = undefined
  w.isStopped = true
  void w.stream?.return(undefined as never)?.catch(() => undefined) // ends the helper
}

/**
 * Pauses the reply being read, and makes sure of it. The panel can't pause a reply it has not picked
 * up, and SayIt answers yes to a pause sent while it prepares, then plays on: so it looks again until
 * the voice itself says paused. A ▶ pressed meanwhile ends that: you asked to hear it.
 */
async function pauseForMic($: MicHost, who: string): Promise<void> {
  const id = session.watching
  const resumes = session.resumes
  const isMine = () => id !== undefined && session.watching === id && session.resumes === resumes
  for (let i = 0; i < MIC_TRIES && isMine(); i++) {
    const state = (await read($, player))?.state
    if (!isMine()) return
    if (state === 'playing') {
      if (i === 0) ev($, `mic: turned on by ${who}, pausing`)
      await togglePause($)
    } else if (state === 'paused') {
      const job = (await listJobs($))?.find(j => j.id === id)
      if (!isMine() || (job && (job.state === 'paused' || !isLive(job)))) return
      if (job?.state === 'playing') await control($, 'pause')
    }
    await wait($, state ? MIC_RETRY_MS : 20) // no player yet: it shows within moments of a start
  }
}

/**
 * A reading with the Mac's voice offers SayIt in a dialog: once a session, at most once a day,
 * never again once told so. Choosing it opens SayIt's site in the browser.
 */
async function offerSayIt($: StoreHost & AskHost & RunHost & PanelFindHost & ToastHost): Promise<void> {
  if (voice !== 'mac' || sayItDown || session.offeredSayIt) return
  session.offeredSayIt = true
  const last = await $.store.get(MAC_VOICE_KEY)
  if (last === 'never' || (typeof last === 'number' && Date.now() - last < ASK_EVERY_MS)) return
  await $.store.set(MAC_VOICE_KEY, Date.now())
  // With the artifact tools there, a Claude voice is one answer away: SpeakIt Panel comes first.
  const canPanel = await artifactsConnected($)
  const answer = await $.ui
    .ask(canPanel ? ASK_PANEL : ASK_SAYIT, { header: 'Voice', options: canPanel ? [SET_UP, GET_IT, NOT_NOW, NEVER] : [GET_IT, NOT_NOW, NEVER] })
    .catch(() => NOT_NOW)
  if (answer === NEVER) await $.store.set(MAC_VOICE_KEY, 'never')
  else if (answer === GET_IT) await $.process.run(['/usr/bin/open', SAYIT_SITE], { timeoutMs: 5_000 }).catch(() => undefined)
  else if (answer === SET_UP) await setUpPanel($)
}

/**
 * Shared: the session whose player was last shown (drawn, or its window focused again). Only that
 * session reads its replies aloud by itself; the others keep theirs ready for ▶ and ⌃⌥P.
 */
const ON_SCREEN_KEY = 'onScreen'
type SessionIdHost = { session: { id: () => Promise<string> } }

/** Whether this session is the one on screen. Until any player has been shown, every session is. */
async function isOnScreen($: StoreHost): Promise<boolean> {
  const shown = await $.store.get(ON_SCREEN_KEY).catch(() => undefined)
  if (typeof shown !== 'string') return true
  return shown === (await ($ as unknown as SessionIdHost).session.id().catch(() => shown))
}

const KEYS = '⌃⌥P'

// ── Reporting a problem ──────────────────────────────────────────────────────────────────────
// ⚑ and /speakit bug put this request in the prompt box. The person sends it; their own Claude
// reads the logs (which hold no reply text, only fingerprints) and shows the issue before posting.

export const BUG_REQUEST =
  'Help me report a SpeakIt bug. Read the last 100 lines of ~/.claude/speakit/events.log, keys.log and voice.log, ' +
  'and my SpeakIt version (claude plugin list) and macOS version. If I haven\'t said what went wrong, ask me in one question. ' +
  'Then draft a GitHub issue for cesarnml/speakit: what happened, what I expected, and the log lines from around then. ' +
  'Leave out anything personal: names, project names, and paths beyond ~/.claude/speakit. ' +
  'Show me the exact issue text, and open it with gh only after I say yes. Without gh, give me the text to paste at https://github.com/cesarnml/speakit/issues/new.'

/** Fills the prompt box with the bug request; answers what the person should do next. */
async function reportBug($: { prompt: { read: EngineInterface['prompt']['read']; fill: EngineInterface['prompt']['fill'] } }): Promise<string> {
  const draft = await $.prompt.read().catch(() => ({ text: '' }))
  if (draft.text.trim() !== '') return 'Clear the prompt box, then press ⚑ again'
  const filled = await $.prompt.fill({ text: BUG_REQUEST, mode: 'replace' }).catch(() => undefined)
  ev($, `bug: report request ${filled?.isFilled ? 'in the prompt box' : 'could not be placed'}`)
  if (!filled?.isFilled) return 'Couldn’t fill the prompt box: type /speakit bug'
  return 'Bug report ready: press Enter to send'
}
const keys = { isRunning: false, saidTaken: false }

/** Starts this session's key helper, unless it runs already or the mod has none built. */
type KeysHost = Host & StoreHost & ToastHost & FsHost & ClockHost & StateDollar
async function holdKeys($: KeysHost & { plugin: { root: string }; process: EngineInterface['process'] }, resume?: number): Promise<void> {
  if (keys.isRunning) return
  const helper = helperPath($)
  keys.isRunning = true
  try {
    if (!(await $.fs.exists(helper))) return
    const argv = resume === undefined ? [helper] : [helper, '--resume', String(resume)]
    let rest = '' // a line the last read cut short
    for await (const { stream, text } of $.process.spawn({ argv })) {
      if (stream !== 'stdout') continue
      const lines = (rest + text).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const [word, arg] = line.trim().split(' ')
        if (word !== 'press') ev($, `key: ${line.trim()}`)
        if (word === 'ready' && arg !== undefined && Number.isInteger(Number(arg))) await update($, keysHelper, () => Number(arg))
        if (word === 'busy') await update($, keysHelper, () => null) // another session holds the key
        if (word === 'press') await pressKeys($).catch(() => undefined) // a failed press keeps the key
        if (word === 'taken' && !keys.saidTaken) {
          keys.saidTaken = true
          await say($ as unknown as StateDollar, `Another app holds ${KEYS}: not reading here`)
        }
      }
    }
  } finally {
    keys.isRunning = false // ended: another session took the key, or it failed; shown again, it restarts
  }
}

// While a reply is playing or paused in any session, ⌃⌥P works from any app, so it can pause
// Claude reading from wherever you are, or silence a session you moved away from. The session
// with the reply writes its Claude process's pid to ~/.claude/speakit/keys.global; the helper
// holding the key holds it in every app while that process lives (keys.swift). Idle, the key is
// held only while Claude is in front, so it takes ⌃⌥P from no other app longer than it must.
const KEYS_GLOBAL = '.claude/speakit/keys.global'
type GlobalKeyHost = StateDollar & {
  env: { get: (name: string) => Promise<string | undefined> }
  fs: { read: (path: string) => Promise<string>; write: (path: string, text: string) => Promise<unknown>; rename: (from: string, to: string) => Promise<void>; remove: (path: string) => Promise<void> }
  process: { hookEnv: () => Promise<Record<string, string>> }
}
let wroteGlobal = false // whether keys.global names this session now, by its last write

/** Names this session in keys.global while it has a reply in the player; else takes its name away. */
async function syncGlobalKey($: StateDollar): Promise<void> {
  const has = (await read($, player)) !== null
  if (has === wroteGlobal) return
  wroteGlobal = has
  const me = (await ($ as unknown as GlobalKeyHost).process.hookEnv())['CLAUDE_PID']
  const home = (await ($ as unknown as GlobalKeyHost).env.get('HOME'))?.replace(/\/$/, '')
  if (!home || !me) return
  const file = `${home}/${KEYS_GLOBAL}`
  if (has) {
    await ($ as unknown as GlobalKeyHost).fs.write(`${file}.tmp`, `${me}\n`)
    await ($ as unknown as GlobalKeyHost).fs.rename(`${file}.tmp`, file) // in one step: the helper sees no half-written file
    ev($, 'key: global while a reply plays')
    return
  }
  // Another session may have named itself since: only our own name is taken away.
  const named = (await ($ as unknown as GlobalKeyHost).fs.read(file).catch(() => '')).trim()
  if (named === me) await ($ as unknown as GlobalKeyHost).fs.remove(file).catch(() => undefined)
  ev($, 'key: back to Claude only')
}

/** Stops a reply another session is reading aloud now; whether there was one. A paused one waits. */
async function silenceOthers($: KeysHost): Promise<boolean> {
  const others = (await readingJobs($)).ids.filter(id => !ownJobs.includes(id))
  if (others.length === 0) return false
  const talking = (await listJobs($))?.filter(j => others.includes(j.id) && isLive(j) && j.state !== 'paused') ?? []
  if (talking.length === 0) return false
  ev($, 'press: silence the reply another session is reading')
  await stopIfLive($, talking.map(j => j.id))
  return true
}

/**
 * The key does what the band's ▶/⏸ does: idle, it reads the last reply; else it pauses or resumes.
 * With another session still talking, it first silences that one.
 */
async function pressKeys($: KeysHost): Promise<void> {
  const cur = await read($, player)
  if (cur) {
    ev($, `press: ${cur.state === 'playing' ? 'pause' : 'resume'}`)
    return togglePause($)
  }
  if (session.startingRead !== undefined) {
    // A reply is on its way to SayIt: the press pauses it as it starts (a second one takes that back).
    const s = session.startingRead
    session.pauseOnPlay = session.pauseOnPlay === s ? undefined : s
    ev($, `press: ${session.pauseOnPlay === s ? 'pause' : 'unpause'} the reading starting`)
    return
  }
  // Another session is still talking (you moved here while it read): the first press only
  // silences it. A second press, with nothing talking, plays this session's last reply.
  if (await silenceOthers($)) return
  const last = await read($, lastReply)
  const canSpeak = await read($, hasSayIt)
  ev($, last && canSpeak ? `press: play last reply ${gist(last)}` : `press: nothing to play${last ? ' (no voice)' : ''}`)
  if (last && canSpeak) await readAloud($, last, true)
}

/** Moves to reply time `t`; before the part the job playing now starts at, that part is re-spoken. */
async function seekTo($: Host & StoreHost & ClockHost & StateDollar, t: number): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  if (voice === 'panel') {
    // SpeakIt Panel's voice goes by paragraph: to the start of the one at that point.
    if (await panelGoto($ as unknown as PanelHost, t)) ev($, 'panel: go to a paragraph')
    return
  }
  if (session.respeaking !== undefined && session.respeaking === session.generation) {
    // A re-speak is starting: which job a seek would reach, and where its part starts, is known
    // only once SayIt answers, so the seek waits for that (respeakFrom).
    session.seekAfter = Math.max(0, t)
    await showPlayer($, (q): Player => q && { ...q, elapsed: Math.max(0, t) })
    return
  }
  if (t < session.offset - 0.05) {
    if (cur.state === 'paused' && !session.respeakOnResume) session.heldAt = await position($, cur) // before this seek
    await showPlayer($, (q): Player => q && { ...q, elapsed: Math.max(0, t) })
    // Paused, nothing is sent: a new reading would start at once (as with a speed), so ▶ re-speaks
    // from here, at the speed chosen meanwhile, if any.
    if (cur.state === 'paused') session.respeakOnResume = true
    else await respeakFrom($, t, session.audioRate)
    return
  }
  session.respeakOnResume = false // back in the part SayIt holds: a plain seek
  const target = heldTarget(t - session.offset)
  await showPlayer($, (q): Player => q && { ...q, elapsed: session.offset + target })
  await control($, 'seek', target)
}

/** With SpeakIt Panel: back to the start of this paragraph or the one before, or on to the next. */
async function skipParagraph($: Host & StoreHost & ClockHost & StateDollar, delta: -1 | 1): Promise<void> {
  if (!(await read($, player))) return
  if (await panelControl($ as unknown as PanelHost, 'skip', delta)) ev($, `panel: skip ${delta > 0 ? 'ahead' : 'back'}`)
}

/** Skips `delta` seconds of the reply, back or ahead, as a podcast player's ±10 buttons do. */
async function skipBy($: Host & StoreHost & ClockHost & StateDollar, delta: number): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  await seekTo($, Math.max(0, Math.min((await position($, cur)) + delta, cur.duration)))
}

async function togglePause($: Host & StoreHost & StateDollar & ClockHost): Promise<void> {
  const cur = await read($, player)
  if (!cur) return
  const pausing = cur.state === 'playing'
  if (!pausing) session.resumes++
  // The latest speed clicked: one still settling, else one settled while paused.
  const chosen = pausing ? undefined : (session.pendingRate ?? session.rateOnResume)
  const isSought = session.respeakOnResume
  // Where SayIt holds the paused job: a refused re-speak resumes there, not at a time sought before it.
  const held = session.heldAt
  session.rateOnResume = undefined
  session.respeakOnResume = false
  if (!pausing && (isSought || (chosen !== undefined && Math.abs(chosen - session.audioRate) >= 0.01))) {
    // A speed chosen, or a seek back, while paused: play on from this word, as a new reading.
    const rate = chosen ?? session.audioRate
    const at = await position($, cur)
    // Applied here, so a settle still to come has nothing left to do.
    if (chosen !== undefined) session.rateClicks++
    // Shown playing at once; the anchor holds here until the new job's follower sets its own.
    await update($, player, (p): Player => p && { ...p, state: 'playing', rate })
    session.pendingRate = rate
    const saved = (rate: number) =>
      Promise.all([$.store.set(RATE_KEY, rate), update($, idleShown, (q): Idle => ({ ...q, rate }))])
    session.soughtOnRefusal = false
    if (await respeakFrom($, at, rate)) {
      if (chosen !== undefined) await saved(chosen) // as a settle saves it
      return
    }
    // No new reading: play on the job SayIt holds, at its own speed, and show that, unless ⏸ was
    // pressed meanwhile. That speed is the one saved, too: the chosen one never played.
    session.pendingRate = undefined
    if (chosen !== undefined) await saved(session.audioRate)
    if ((await read($, player))?.state !== 'playing') {
      await update($, player, (p): Player => p && { ...p, rate: session.audioRate })
      return
    }
    const isResumed = await control($, 'resume')
    // A seek held through the refusal moved the reading already; else, where SayIt holds it.
    const moved = session.soughtOnRefusal
    session.soughtOnRefusal = false
    const resumedAt = isSought ? held : at
    await showPlayer($, (p): Player => p && { ...p, elapsed: moved ? p.elapsed : resumedAt, state: isResumed ? 'playing' : 'paused', rate: session.audioRate })
    return
  }
  const at = await position($, cur) // where the clock has counted to: the pause holds it there
  await showPlayer($, (p): Player => p && { ...p, elapsed: at, state: pausing ? 'paused' : 'playing' })
  if (!(await control($, pausing ? 'pause' : 'resume'))) {
    await showPlayer($, (p): Player => p && { ...p, state: cur.state }) // SayIt said no: show it as it is
  }
}

/**
 * After a reload: follows again the job the last load was following, if SayIt still has it live.
 * The last load's turn may still be handing a reply to SayIt as this one starts, so the record is
 * looked for a few times, a second apart.
 */
async function adoptFollowing($: Host & StoreHost & StateDollar & ClockHost, kept: Following): Promise<void> {
  const generation = session.generation
  for (let attempt = 0; attempt < ADOPT_TRIES; attempt++) {
    if (attempt > 0) await wait($, TICK_MS)
    if (session.generation !== generation) return // this load started following something itself
    const record = (attempt === 0 ? kept : null) ?? (await read($, following))
    if (!record) continue
    const live = (await listJobs($))?.find(j => j.id === record.id)
    if (session.generation !== generation) return
    if (!isLive(live)) {
      // The last load may still be handing SayIt a newer job (a re-speak): look again.
      if (attempt < ADOPT_TRIES - 1) continue
      await update($, following, () => null)
      await update($, player, () => null) // a player the last load left showing
      void syncGlobalKey($).catch(() => undefined)
      return
    }
    session.offset = record.offset
    session.charOffset = record.charOffset
    session.reply = record.reply
    void followPlayback($, record, record.rate, live?.state === 'paused').catch(() => undefined)
    return
  }
}

/**
 * The main conversation's last answer, as `turn.complete` would have given it: the assistant's
 * text after the last tool round, read from the transcript. Undefined when there is none or the
 * read fails: ▶ then stays dim.
 */
const ROWS_ON_RECORD = 600 // ten replies back, even in a session heavy with tool calls

/**
 * The transcript's answers, newest first: each turn's text after its last tool round. Empty when
 * there is none or the read fails. The first is ▶'s reply after a restart; all are the picker's.
 */
async function answersOnRecord($: { session: { messages: (args: { last: number }) => Promise<unknown> } }): Promise<string[]> {
  const got = await $.session.messages({ last: ROWS_ON_RECORD })
  if (!Array.isArray(got)) return []
  const rows = got as Row[]
  const answers = answersIn(rows)
  // A session that ended mid-turn offers its last finished answer, wherever it is.
  const last = lastAnswer(rows)
  return last !== undefined && answers[0] !== last ? [last, ...answers.filter(a => a !== last)] : answers
}

// ── The band's picker of past replies, kept in the band's state (a reload keeps it): filled from
// the transcript as the session opens, then added to by each answer. Nothing is read while you pick.
let replySeq = 0

/** Puts `texts` (newest first) in the picker in place of what it held; the newest is the one picked. */
async function setReplies($: StateDollar, texts: readonly string[]): Promise<void> {
  const stamp = Date.now().toString(36)
  const choices = texts.slice(0, REPLIES_KEPT).map(text => ({ value: `r${stamp}-${++replySeq}`, label: replyLabel(text), text }))
  await update($, replyChoices, () => choices)
  await update($, chosenReply, () => null)
}

/** A new answer: first in the picker, and picked. */
async function addReply($: StateDollar, text: string): Promise<void> {
  const texts = (await read($, replyChoices)).map(c => c.text)
  await setReplies($, texts[0] === text ? texts : [text, ...texts])
}

/** A reply picked in the band: it is read aloud now, and ▶ plays it again. */
async function pickReply($: Host & StoreHost & ToastHost & FsHost & ClockHost & StateDollar, value: string): Promise<void> {
  const text = (await read($, replyChoices)).find(c => c.value === value)?.text
  if (text === undefined) return
  ev($, `pick: ${gist(text)}`)
  await update($, chosenReply, () => value)
  await update($, lastReply, () => text)
  await readAloud($, text, true)
}


const PRONOUNCE_TOOL = 'mcp__speakit__pronounce'

async function registerDictionaryTools($: {
  command: { register: (c: { name: string; description: string; argumentHint?: string; immediate?: true }) => Promise<unknown> }
  tool: { register: (t: Record<string, unknown> & { name: string; description: string }) => Promise<unknown> }
}) {
  await Promise.all([
    $.command.register({
      name: 'speakit',
      description: 'Show or hide the player above the prompt, turn reading aloud on or off, or fix how a word sounds',
      argumentHint: '[show | hide | auto | quiet | say <word> <sounds like> | forget <word> | words | panel | bug]',
      immediate: true,
    }),
    $.tool.register({
      name: 'pronounce',
      description:
        "Adds a fix to the user's own SpeakIt pronunciation dictionary, used when Claude's replies are read aloud. " +
        'Call it when the user says a word or phrase is pronounced wrong. `term` is the word as written ' +
        '(a whole phrase when the sound depends on context, e.g. "lives next to"); `sounds_like` is a ' +
        'sound-alike spelling that any voice reads right, e.g. "N gin X" for nginx. ' +
        'An entry written all in lowercase matches any case. It never shares anything upstream.',
      inputSchema: {
        type: 'object',
        properties: {
          term: { type: 'string', description: 'The word, phrase or symbol as it appears in text.' },
          sounds_like: { type: 'string', description: 'How it should sound, spelled so a voice reads it right.' },
        },
        required: ['term', 'sounds_like'],
      },
      isDeferred: true,
      searchHint: 'pronounce pronunciation mispronounced read aloud speech dictionary SpeakIt',
      whenToUse: 'The user says a word is pronounced wrong when SpeakIt reads replies aloud.',
      title: 'Pronunciation fix',
    }),
  ])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    session.offeredSayIt = false // the store's day limit keeps a new session from asking again too soon
    session.offeredPanel = false
    whenBusy(() => void say($ as unknown as StateDollar, PANEL_BUSY).catch(() => undefined))
    void registerDictionaryTools($).catch(() => undefined)
    const [isOn, found] = await Promise.all([isAutoReadOn($), findVoice($).then(v => v !== undefined)])
    await update($, autoRead, () => isOn)
    await update($, hasSayIt, () => found)
    void trimLog($ as unknown as Parameters<typeof trimLog>[0]).catch(() => undefined)
    ev($, `start: voice ${voice ?? 'none'}, auto-read ${isOn ? 'on' : 'off'}`)
    void lookAtSayIt($ as unknown as Host & StateDollar).catch(() => undefined) // the band's SayIt head and voice
    if (sayItInstalled) void watchSayIt($ as unknown as Parameters<typeof watchSayIt>[0]).catch(() => undefined)
    // With any voice (SayIt's reads along). Published into this session, so the Artifacts pane lists
    // it and ▤ opens at once instead of failing, publishing, then retrying.
    openOnSend = false
    publishedHere = false // a new session (a /clear, a resume): its Artifacts pane lists nothing yet
    // A panel already open and listening (a reload, or the panel open in another session) is left
    // as it is: a publish reloads it, and the reload undoes its Start listening. ▤ publishes here
    // only if this session's pane then needs it.
    if (hasPanel())
      void (async () => {
        if ((await panelListening($ as unknown as PanelHost)) === true) return ev($, 'panel: listening, startup publish skipped')
        await publishForPane($ as unknown as PanelFindHost & ClockHost, 'startup')
      })().catch(() => undefined)
    if (hasPanel()) void lookAtPane($ as unknown as PanelFindHost).catch(() => undefined) // ▤ starts the right colour
    if (hasPanel()) void watchPane($ as unknown as Parameters<typeof watchPane>[0]).catch(() => undefined) // and stays right
    // A reload starts the module over with no follower: take the player down, then follow again
    // a job the last load was following, if SayIt still has it live.
    const kept = await read($, following)
    await endPlayer($)
    const rate = await chosenRate($)
    await update($, idleShown, (cur): Idle => ({ ...cur, rate: rate ?? 1 }))
    if (found) void adoptFollowing($, kept).catch(() => undefined)
    // After an app restart the band has no reply in hand: ▶ gets the transcript's last answer (it
    // never plays by itself). A reload keeps the one the band had, and the picker's list, unless the
    // list is new to this load (the update that brought it): then it is filled from the transcript.
    // A placeholder kept by an older version (a turn with no words) is dropped the same way.
    const inHand = await read($, lastReply)
    const choices = await read($, replyChoices)
    if (inHand === null || !isSpoken(inHand) || choices.length === 0 || choices.some(c => !isSpoken(c.text))) {
      const answers = await answersOnRecord($).catch(() => [] as string[])
      if (answers[0] !== undefined) await update($, lastReply, cur => (cur !== null && isSpoken(cur) ? cur : answers[0]!))
      await setReplies($, answers) // the band's picker of past replies
    }
    // A reload ended this session's key helper: start it again, unless another session took the key.
    const helperPid = await read($, keysHelper)
    if (helperPid !== null) void holdKeys($, helperPid).catch(() => undefined)
    return started
  })

  // What can follow /speakit, offered as it is typed.
  on('prompt.autocomplete', async (_$, e, next) => {
    const below = await next(e)
    const mine = optionsFor(e.text, e.cursor).map(o => ({ text: o.name, description: o.does }))
    return mine.length === 0 ? below : { suggestions: [...mine, ...below.suggestions] }
  })

  // Fixes to how words sound: the person's /speakit, and a tool Claude calls when told a word is
  // read wrong. Both write the person's own dictionary; sharing upstream stays their choice.
  on('command.run', { command: 'speakit' }, async ($, e) => {
    const asked = parseCommandArgs(e.args)
    const shown = (text: string) => ({ text, isTextDisplayOnly: true as const })
    if (asked.kind === 'bug') return shown(await reportBug($))
    if (asked.kind === 'panel') return shown(await panelCommand($ as unknown as PanelFindHost))
    if (asked.kind === 'toggle' || asked.kind === 'show' || asked.kind === 'hide')
      return shown(await playerTo($ as unknown as StateDollar, asked.kind))
    if (asked.kind === 'auto') return shown(await readAll($))
    if (asked.kind === 'quiet') return shown(await goQuiet($))
    if (asked.kind === 'say') return { text: await addEntry($ as unknown as DictionaryHost, asked.term, asked.sound) }
    if (asked.kind === 'forget') return { text: await removeEntry($ as unknown as DictionaryHost, asked.term) }
    if (asked.kind === 'words') return { text: await listEntries($ as unknown as DictionaryHost) }
    return { text: HELP }
  }).catch(() => ({ text: 'SpeakIt could not do that. Try again in a moment.' }))

  on('tool.run', { tool: PRONOUNCE_TOOL } as { tool: never }, async ($, e) => {
    const input = e as unknown as { term?: unknown; sounds_like?: unknown }
    if (typeof input.term !== 'string' || typeof input.sounds_like !== 'string') {
      return { deny: 'Give `term` and `sounds_like` as text.' }
    }
    return { result: await addEntry($ as unknown as DictionaryHost, input.term, input.sounds_like) }
  }).catch(() => ({ deny: 'SpeakIt could not save the fix to your dictionary.' }))

  on('turn.complete', async ($, e, next) => {
    // The main loop's own answer only: no subagent reports, interruptions, refusals or errors, and
    // not the placeholder of a turn with no words (Latest stays the reply before it).
    if (e.agentId === undefined && e.reason === 'answer' && isSpoken(e.answer)) {
      // The core goes on at once; the hook still waits for SayIt to take the job (the follower runs
      // on, detached): a reload at the end of a turn that changed the mod retires this
      // environment's `$` once its hooks return, and a detached start would never reach SayIt.
      const reading = readAloud($, e.answer).catch(() => undefined) // notes the prompt count now
      const result = await next(e)
      await update($, lastReply, () => e.answer)
      await addReply($, e.answer).catch(() => undefined)
      await reading
      return result
    }
    return next(e)
  })

  // Quitting Claude Code (or /clear, a resume, a signal) stops the reply this session is reading.
  // Only its own jobs: another session's reading goes on. The exit's bound is short, so the stop
  // gets what is left of it and the end goes on either way.
  on('session.end', async ($, e, next) => {
    if (along.sent && along.sent.state !== 'stopped') {
      readAlongStopped(await $.clock.now(), $) // the panel stops following before the session goes
      const left = Math.max(0, Math.min(1_500, next.budget.remainingMs - 200))
      await Promise.race([along.chain, $.clock.sleep(left, { signal: next.signal }).catch(() => undefined)])
    }
    const ids = [...ownJobs]
    const kept = await read($, following).catch(() => null)
    if (kept?.id && !ids.includes(kept.id)) ids.push(kept.id)
    if (ids.length > 0) {
      ev($, `end: ${e.reason}, stop reading`)
      const left = Math.max(0, Math.min(3_000, next.budget.remainingMs - 200))
      await Promise.race([stopIfLive($, ids).catch(() => false), $.clock.sleep(left, { signal: next.signal }).catch(() => undefined)])
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // /speakit is a control, like the player's buttons: it does not mean the person moved on.
    if (e.command?.name === 'speakit') return next(e)
    if (!e.isMeta && PERSON_ORIGINS.has(e.origin.kind)) {
      session.promptCount += 1
      if (hasPanel() && !publishedHere)
        void (async () => {
          if ((await panelListening($ as unknown as PanelHost)) === true) return
          await publishForPane($ as unknown as PanelFindHost & ClockHost, 'prompt')
        })().catch(() => undefined)
      if (openOnSend) {
        openOnSend = false
        void openAfterSend($ as unknown as PanelFindHost & ClockHost).catch(() => undefined)
      }
      void (async () => {
        await $.store.set(PROMPTS_KEY, (await promptSeq($)) + 1)
        ev($, 'prompt: stop reading')
        await clearWaiting($ as unknown as Parameters<typeof clearWaiting>[0]) // the person moved on
        await stopReading($)
        const isOn = await isAutoReadOn($)
        await update($, autoRead, () => isOn) // pick up a switch flipped in another session
      })().catch(() => undefined)
    }
    return next(e)
  })

  // A click on the bar: `seek` is the fraction of the reply to move to. Its `shown`: this session
  // is on screen, so it takes the ⌃⌥P key (desktop only, for now).
  on('ui.message', async ($, e, next) => {
    if ((e.element === 'scrub' || e.element === 'on-screen-cell') && (e.data as { shown?: unknown } | null)?.shown === true) {
      if (e.element === 'on-screen-cell') ev($, 'on screen, player hidden')
      const id = await $.session.id().catch(() => undefined)
      if (id) await $.store.set(ON_SCREEN_KEY, id).catch(() => undefined)
      if (hasPanel()) void lookAtPane($ as unknown as PanelFindHost).catch(() => undefined) // back on screen: ▤ right at once
      if (e.surface === 'desktop') void holdKeys($).catch(() => undefined) // runs for the helper's life
      return next(e)
    }
    const room = (e.data as { room?: unknown } | null)?.room
    if (e.element === 'room' && typeof room === 'number' && Number.isFinite(room)) {
      if (!takesWidth(roomWidths, room, await read($, bandRoom), await $.clock.now())) return next(e)
      ev($, `band: ${room} columns`)
      await update($, bandRoom, () => room)
      return next(e)
    }
    const laid = (e.data as { columns?: unknown } | null)?.columns
    if (e.element === 'scrub' && typeof laid === 'number' && Number.isFinite(laid)) {
      // The slot says so only when the drawn bar would change, and again until the band agrees.
      if (!takesWidth(barWidths, laid, (await read($, barColumns)) ?? SCRUB_COLUMNS, await $.clock.now())) return next(e)
      ev($, `bar: slot ${laid} columns, drawn ${drawnBarPx(laid)} px`)
      await update($, barColumns, () => laid)
      return next(e)
    }
    const seek = (e.data as { seek?: unknown } | null)?.seek
    if (e.element === 'scrub' && typeof seek === 'number' && Number.isFinite(seek)) {
      const cur = await read($, player)
      if (cur && cur.duration > 0) await seekTo($, Math.min(1, Math.max(0, seek)) * cur.duration)
    }
    return next(e)
  })

  // Top left, in the band above the prompt, on every surface: out of the way of the footer's
  // model and permission labels at any width. (The desktop's footer row also takes buttons, via
  // 'SessionMode', and the hint line via 'PromptHint', if it ever moves back.)
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e) // a survey holds the band
    if (await read($, playerHidden)) {
      // Nothing at all, unless there is something to say (why a reply isn't read, say).
      const note = (await read($, bandNotes)).at(-1)
      return note ? noteLine($, $.ui.resolve(e), note) : next(e)
    }
    return drawChip($, $.ui.resolve(e), e.surface)
  })
  // The terminal's player never says which session is on screen, so there is nothing to keep there.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) =>
    e.surface === 'desktop' && (await read($, playerHidden)) ? onScreenCell($.ui.resolve(e)) : next(e),
  )
}

// The player's icons, drawn as a podcast player's: circular arrows around a bold 10, a solid play
// triangle, pause bars. A Button holds only text, so on surfaces that draw Svg the icon is an Svg
// with a borderless Button of blank text laid over it to take the press; the terminal draws the
// glyphs as the Button's text.
const INK = '#A8AEB5' // the icons: a neutral that reads on light and dark; teal is kept for meaning
const FADED = '#8A8F9866' // a disabled icon
const DIM_MARK = '#8A8F98' // the mark while off
const STOP = '\u25A0\uFE0E'
const ICON_PX = 20
const ICON_COLUMNS = 3
// Two reports of a width can chase each other, a redraw each: a session open in two windows of
// different widths, or a bar that squeezes its own slot. A width that has just given way to a
// narrower one three times is then held off for a while (longer each time), so the narrower one stays.
const CHASE_MS = 5_000
const HOLD_MS = 60_000
type Widths = { left: { width: number; at: number }[]; held: Map<number, { until: number; times: number }> }
const newWidths = (): Widths => ({ left: [], held: new Map() })
const barWidths = newWidths()
const roomWidths = newWidths()
let barLayout = ''

/** Whether to take the reported width over the one shown now (null: none yet). */
function takesWidth(w: Widths, width: number, shown: number | null, now: number): boolean {
  if (shown === null || width === shown) return true
  if (width < shown) {
    w.left = [...w.left.filter(l => now - l.at < CHASE_MS), { width: shown, at: now }]
    return true
  }
  const hold = w.held.get(width)
  if (hold && now < hold.until) return false
  if (w.left.filter(l => l.width === width && now - l.at < CHASE_MS).length < 3) return true
  const times = Math.min((hold?.times ?? 0) + 1, 6)
  w.held.set(width, { until: now + HOLD_MS * 2 ** (times - 1), times })
  return false
}

const BAR_SHRINK = 1000 // the bar and its row take nearly all of any shortfall before the rest gives way
const FONT = '-apple-system,BlinkMacSystemFont,system-ui,sans-serif'

function skipIconSvg(direction: 'back' | 'ahead', color: string): string {
  const arc =
    direction === 'back'
      ? 'M12 5A8 8 0 1 1 5.07 9M14.6 2.6 12 5l2.6 2.4'
      : 'M12 5A8 8 0 1 0 18.93 9M9.4 2.6 12 5 9.4 7.4'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
    `<path d="${arc}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<text x="12" y="16.6" text-anchor="middle" font-family="${FONT}" font-size="7.5" font-weight="700" fill="${color}">10</text></svg>`
  )
}

/** Skip to the previous or next paragraph: a bar and a double chevron, as a track skip. */
function paragraphIconSvg(direction: 'back' | 'ahead', color: string): string {
  const shape =
    direction === 'back'
      ? `<rect x="5" y="6" width="2.4" height="12" rx="1" fill="${color}"/><path d="M18.5 6.6v10.8a.7.7 0 0 1-1.1.6L10 12.6a.7.7 0 0 1 0-1.2l7.4-5.4a.7.7 0 0 1 1.1.6z" fill="${color}"/>`
      : `<rect x="16.6" y="6" width="2.4" height="12" rx="1" fill="${color}"/><path d="M5.5 6.6v10.8a.7.7 0 0 0 1.1.6l7.4-5.4a.7.7 0 0 0 0-1.2L6.6 6a.7.7 0 0 0-1.1.6z" fill="${color}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shape}</svg>`
}

function playIconSvg(isPlaying: boolean, color: string): string {
  const shape = isPlaying
    ? `<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="${color}"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="${color}"/>`
    : `<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" fill="${color}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shape}</svg>`
}

/** What always stays in the band: the wordmark, the four controls, the gaps. */
const KEPT_COLUMNS = 9 + 4 * 3 + 3
const WORDMARK_PX: [number, number] = [74, 24] // the bubble and "SpeakIt", one drawing
// A slot is in cells (about 9 px on desktop), a hover in spaces of the Button's text (about 5 px):
// each slot holds its drawing plus about an icon's padding (3 to 4 px) each side, and its hover is
// centred on it, as wide as the icons' hovers pad theirs.
const WORDMARK_COLUMNS = 9 // 74 px: centred here, the bubble sits over the prompt's + below
const WORDMARK_HOVER = 17
const SPACE_PX = 4.4 // a space of a Button’s text on desktop, as measured
const HOVER_PAD_PX = 4 // the hover's padding each side of a drawing
const SPEED_PX: [number, number] = [34, 20]
const SPEED_COLUMNS = 5 // the 34 px pill, outlined or filled
const SPEED_HOVER = 6
const CLOCK_DRAWN_COLUMNS = 10 // off the terminal: "10:00 / 12:00" fits, with no slack to the pill

/**
 * The bubble and the name drawn as one: "Speak" light in the text colour, "It" heavy in teal, so
 * the two words part at a glance. Off, all of it goes grey and the bubble flat. One drawing, so one
 * press target and one hover; its width never changes.
 */
export function wordmarkSvg(isMoving: boolean, isOn: boolean): string {
  const bubble = markSvg(isMoving, isOn).replace(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    '<svg x="0" y="1" width="36" height="36" viewBox="0 0 64 64">',
  )
  // "Speak" follows the light or dark scheme the app draws in; "It" carries the teal.
  const speak = isOn ? 'class="s"' : `fill="${DIM_MARK}"`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 124 40">` +
    '<style>.s{fill:#1F2328}@media (prefers-color-scheme:dark){.s{fill:#E6E6E6}}</style>' +
    bubble +
    `<text x="38" y="28" font-family="${FONT}" font-size="25">` +
    `<tspan font-weight="300" ${speak}>Speak</tspan><tspan font-weight="800" fill="${isOn ? TEAL : DIM_MARK}">It</tspan></text></svg>`
  )
}

/**
 * The speed, in a slim outlined pill (as podcast players draw it). At any speed but 1× the pill
 * fills, its figure cut out of it, so a changed speed stands out. One size for every speed.
 */
export function speedSvg(rate: number): string {
  const text = formatRate(rate)
  const isNormal = Math.abs(rate - 1) < 0.01
  const figure = `<text x="17" y="13.9" text-anchor="middle" font-family="${FONT}" font-size="10.5" font-weight="650"`
  if (isNormal) {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 20">` +
      `<rect x="1.65" y="3.15" width="30.7" height="13.7" rx="3.2" fill="none" stroke="${INK}" stroke-width="1.3"/>` +
      `${figure} fill="${INK}">${text}</text></svg>`
    )
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 20"><defs><mask id="cut">` +
    `<rect width="34" height="20" fill="#fff"/>${figure} fill="#000">${text}</text></mask></defs>` +
    `<rect x="1" y="2.5" width="32" height="15" rx="3.6" fill="${INK}" mask="url(#cut)"/></svg>`
  )
}

/** The report flag: a pole and a small pennant, drawn faint so it stays out of the way. */
function flagIconSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6.5 3.5v17" stroke="${color}" stroke-width="2" stroke-linecap="round"/><path d="M7.5 4.5h10.2l-2.6 4 2.6 4H7.5z" fill="${color}"/></svg>`
}

function stopIconSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.2" fill="${color}"/></svg>`
}

/**
 * The progress bar: a slim rounded track, centred on the icons' line, its teal fill gliding to the
 * end over the time left at the playing speed. Its CSS does the moving; the source changes only
 * when the bar is re-anchored (syncBar), so the surface redraws it rarely.
 */
export function barSvg(b: Bar, w = SCRUB_PX): string {
  const fill = b ? Math.max(0, Math.min(1, b.fraction)) : 0
  const from = (fill - 1) * w
  const motion =
    b && b.isPlaying && b.seconds > 0
      ? `<style>.f{animation:g ${b.seconds.toFixed(2)}s linear forwards}@keyframes g{from{transform:translateX(${from.toFixed(1)}px)}to{transform:translateX(0)}}</style>`
      : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 20" data-seq="${b?.seq ?? 0}">${motion}` +
    `<defs><clipPath id="t"><rect x="0" y="7.5" width="${w}" height="5" rx="2.5"/></clipPath></defs>` +
    `<rect x="0" y="7.5" width="${w}" height="5" rx="2.5" fill="${FADED}"/>` +
    `<g clip-path="url(#t)"><rect class="f" x="0" y="7.5" width="${w}" height="5" fill="${TEAL}" transform="translate(${from.toFixed(1)} 0)"/></g></svg>`
  )
}

type IconButtonProps = {
  el: ChipElements & { Svg?: unknown }
  id: string
  label: string
  alt?: string // what the drawing shows, when it says more than the label
  svg: string
  glyph: string
  dim?: boolean
  onPress: () => unknown
  columns?: number // the slot's width in cells; the drawing is centred in it
  px?: [number, number] // the drawing's width and height
  hoverSpaces?: number // how many spaces wide the hover is, when the slot's cells fall short
  tip?: boolean // its hover also shows the band's key hint (KeyHint)
}

// The key hint at the band's end: hidden at rest, revealed by ▶/⏸'s hover. A band clips what is
// drawn outside it, and an overlay would take the clicks of what it covers.
const HINT_INK = '#8A8F98'
const PLAY_SCOPE = 'speakit-play-pause'
const HINT_TEXT_PX: Record<string, number> = { Play: 24, Pause: 34 } // the action's width at 12.5 px
const HINT_GAP_PX = 5
const KEYCAP_W = 38

/**
 * The hint as one drawing: the action, then the key as a keycap (a thin outline, a faint inset, a
 * heavier bottom edge) at one place for either action.
 */
export function keyHintSvg(action: string, keys: string): { svg: string; width: number } {
  // One place for the keycap, after the longer word: toggling Play and Pause moves nothing.
  const x = Math.max(HINT_TEXT_PX.Pause ?? 0, HINT_TEXT_PX[action] ?? action.length * 7) + HINT_GAP_PX
  const width = Math.ceil(x + KEYCAP_W + 1)
  return {
    width,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 20">` +
      `<text x="0" y="14" font-family="${FONT}" font-size="12.5" fill="${HINT_INK}">${action}</text>` +
      keycapSvg(x, keys, HINT_INK) +
      `</svg>`,
  }
}

/** A keycap at `x`: a thin outline, a faint inset, a heavier bottom edge, the keys inside. */
function keycapSvg(x: number, keys: string, ink: string): string {
  const mid = x + KEYCAP_W / 2
  return (
    `<rect x="${x + 0.5}" y="2.5" width="${KEYCAP_W}" height="15" rx="3.5" fill="${ink}1F" stroke="${ink}" stroke-width="1"/>` +
    `<line x1="${x + 3}" y1="17.4" x2="${x + KEYCAP_W - 2}" y2="17.4" stroke="${ink}" stroke-width="1" stroke-linecap="round"/>` +
    `<text x="${mid + 0.5}" y="13.6" text-anchor="middle" font-family="${FONT}" font-size="10" font-weight="550" letter-spacing="0.6" fill="${ink}">${keys}</text>`
  )
}

const WAITING_TEXT = 'Reply waiting'
const WAITING_TEXT_PX = 84 // "Reply waiting" at 12.5 px, about

/** The held reply's notice: a teal dot, "Reply waiting", and the key that plays it, in teal. */
export function waitingSvg(keys: string): { svg: string; width: number } {
  const textX = 12
  const x = textX + WAITING_TEXT_PX + HINT_GAP_PX
  const width = Math.ceil(x + KEYCAP_W + 1)
  return {
    width,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 20">` +
      `<circle cx="4" cy="10" r="3.5" fill="${TEAL}"/>` +
      `<text x="${textX}" y="14" font-family="${FONT}" font-size="12.5" font-weight="550" fill="${TEAL}">${WAITING_TEXT}</text>` +
      keycapSvg(x, keys, TEAL) +
      `</svg>`,
  }
}

/** The band's end, right of the flag: the held reply's notice, which holds back the key hint. */
function Messages({ el, action, isWaiting, onPlay }: { el: ChipElements & { Svg?: unknown }; action: string; isWaiting: boolean; onPlay: () => unknown }) {
  const { Box, Button, Svg, Text } = el as any // eslint-disable-line @typescript-eslint/no-explicit-any
  if (isWaiting) {
    // A press plays the held reply, as ▶ and ⌃⌥P do.
    const label = `Play the waiting reply (${KEYS})`
    if (!Svg) {
      return (
        <Button key="reply-waiting" plain label={label} onPress={onPlay}>
          <Text color={TEAL}>{`● ${WAITING_TEXT} ${KEYS}`}</Text>
        </Button>
      )
    }
    const w = waitingSvg(KEYS)
    const columns = Math.ceil(w.width / CELL_PX)
    return (
      <Box key="reply-waiting" flexShrink={0} width={columns} height={1} alignItems="center" justifyContent="center" marginLeft={1}>
        <Svg source={w.svg} alt={`${WAITING_TEXT}, shortcut ${KEYS}`} width={w.width} height={20} />
        <Box key="reply-waiting-hit" position="absolute">
          <Button key="reply-waiting-play" plain label={label} onPress={onPlay}>
            <Text>{' '.repeat(Math.ceil((w.width + 2 * HOVER_PAD_PX) / SPACE_PX))}</Text>
          </Button>
        </Box>
      </Box>
    )
  }
  return Svg ? <KeyHint el={el} action={action} /> : null
}

/** The band's picker of this session's past replies: a pick reads that reply aloud. */
function ReplyPicker({ el, choices, value, onPick }: { el: ChipElements; choices: readonly ReplyChoice[]; value: string; onPick: (value: string) => unknown }) {
  const { Box, Select } = el as any // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!Select) return null
  const options = choices.map((c, i) => ({ value: c.value, label: i === 0 ? `Latest: ${c.label}` : c.label }))
  return (
    <Box key="reply-picker-slot" flexShrink={1} minWidth={0} marginLeft={1}>
      <Select key="reply-picker" options={options} value={value} onSelect={(v: string) => void onPick(v)} />
    </Box>
  )
}

function KeyHint({ el, action }: { el: ChipElements & { Svg?: unknown }; action: string }) {
  const { Box, Svg } = el as any // eslint-disable-line @typescript-eslint/no-explicit-any
  const hint = keyHintSvg(action, KEYS)
  return (
    <Box key="play-pause-tip" display="none" hover={{ scope: PLAY_SCOPE, display: 'flex' }} flexDirection="row" alignItems="center" marginLeft={1}>
      <Svg source={hint.svg} alt={`${action}, shortcut ${KEYS}`} width={hint.width} height={20} />
    </Box>
  )
}

/** A drawing with a Button laid over it, centred on it; the Button's spaces are its hover. */
function IconButton({ el, id, label, alt, svg, glyph, dim, onPress, columns = ICON_COLUMNS, px = [ICON_PX, ICON_PX], hoverSpaces, tip }: IconButtonProps) {
  const { Box, Button, Svg, Text } = el as any // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!Svg) {
    return (
      <Button key={id} plain dimColor={dim} label={label} onPress={onPress}>
        <Text>{glyph}</Text>
      </Button>
    )
  }
  return (
    <Box key={`${id}-icon`} width={columns} height={1} alignItems="center" justifyContent="center">
      <Svg source={svg} alt={alt ?? label} width={px[0]} height={px[1]} />
      {/* Keyed, so a redraw (the clock ticks each second while playing) keeps this node and its
          hover rather than building it anew, which made every hover flicker. */}
      <Box key={`${id}-hit`} position="absolute">
        <Button key={id} plain dimColor={dim ?? false} label={label} onPress={onPress}>
          {/* Its spaces are the hover; with a key hint, they light the hint too. */}
          <Text {...(tip ? { hover: { scope: PLAY_SCOPE, bold: false } } : {})}>{' '.repeat(hoverSpaces ?? columns)}</Text>
        </Button>
      </Box>
    </Box>
  )
}

/** SpeakIt Panel: a window with a side column of lines. */
// SayIt's own menu-bar icon, from its app (Assets.car, MenuBarIcon at 2×): white on clear, so it
// masks a fill of any colour.
const SAYIT_ICON_PNG = 'iVBORw0KGgoAAAANSUhEUgAAACYAAAAmCAYAAACoPemuAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAJqADAAQAAAABAAAAJgAAAACnOgJhAAAC9klEQVRYCe2XzW9MURiHZ6oWJDSkpZpiupAKscLKRypYUOGv6MZKIrqxwkKoSCQiIcTCRyTYWIlGJEKIDSFFLEi7kAgVRX1UGc/vuvfk3JlO7zkzZxKLeZOn5+P+3ve8854z53ZyuYY1KlDfCuRdwheLRenaYDOsgWXxWPM/YRxewXO4Dy/z+fxv2vqYEoJNcAMmwNWGEB6A1uCZEbQNrkItNobz7mDJEawbXteSUYlvP2OnY5N8iDIxARbw8BEsTUQB2m/E6ODcjbnGarKFJKXxaQiZlJaY7RszVTES6yHAHQhtRQK2ULEvroFTFcOpz9XRU6cCbPDxMYlRrWYct/k4e2p7fPQmMZy6YZ6Ps6d2sY/eTqzg41iF1vl8Kbad2KwqFvNx0avK2ezEvjp7VSfs4xzPdHW1Ext2dapStw6/gySXuqIqxTKi+Fv5AWFLJXGA+T/E6OU+u5kVy66Y/k25neVQ43OtN0AR7HVzjLsgtc1GwKfQ7XyhxoWz3N8iOMtaqpwSao4TOsfwEH2zg6aTCGmfwEqNA9tD4m0hqXEloEJgJ5nT8XkMl6CT+U+0qesix+Qkc/16UAdTtb7HcXeS1H76t2Av3AP957EdpjYcmuAUhLRjBCskK9LfCD+gFUZhB1yHo4nGnLFkgqpp//fAYDIXoO0lhv1KUoX0bi7ACCyC9zAfIitLTLMkN0GzC+5qHMCWE6PLiqMzrPOt7V0IH2EufIbIpkxMT0hO5+FwpKr9zyghrlhh9EvrIihZ/WB5AKthCLKNPW+HEDZIEFUoMvVBV8UZOA/r4Re0Jxrt83SmLQ1hI+yA7snI4v4kiexjQmtcg8vwDiLLSswcxsRhmlZbfwJ0ZpaAtkjn5g0cgTIjwejHCQke5+FTO/kysT2Bw1ZwtWcIddVom4T6EXZM135WxVa5BkKn6vKh/71u6Jut84hhpBW/lbFirVFmdzqQdGbL3BQVK8Y2zCDEHHhREsp8u+J5e7yCueESfWPYqMB/WYG/fsOIpl1sqJgAAAAASUVORK5CYII='

/** SayIt's menu-bar icon, a head speaking, in `color`. */
function sayItIconSvg(color: string): string {
  const png = `data:image/png;base64,${SAYIT_ICON_PNG}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 38 38">` +
    `<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="38" height="38">` +
    `<image width="38" height="38" href="${png}" xlink:href="${png}"/></mask></defs>` +
    `<rect width="38" height="38" fill="${color}" mask="url(#m)"/></svg>`
  )
}

/** A speaker: the voice that reads. */
function speakerIconSvg(color: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z"/><path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.8 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>`
  )
}

function panelIconSvg(color: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-linecap="round">` +
    `<rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke-width="1.8"/><path d="M14.5 5v14" stroke-width="1.8"/>` +
    `<path d="M16.8 9.2h1.6M16.8 12h1.6M16.8 14.8h1.6" stroke-width="1.5"/></svg>`
  )
}

/** The auto-read chip and, while a reply plays, the player. */
// The elements differ by surface; these are the ones every surface here has.
type ChipElements = { Box: unknown; Button: unknown; Client: unknown; Text: unknown; Svg?: unknown }

/** What a toast would say, with its ×: on the player, or on a line of its own while that is hidden. */
function noteLine($: EngineInterface, elements: object, note: BandNote) {
  const { Box, Button, Text } = elements as ChipElements as any // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    <Box key="band-note-line" flexDirection="row" flexShrink={1} minWidth={0} marginLeft={1}>
      {note.until === 'waiting' && voice === 'panel' ? (
        // The reply waits for the panel: a press shows it. The click that lets it speak has to
        // land in the panel itself (a browser rule), so the note says where.
        <Button key="band-note" plain label="Show SpeakIt Panel" onPress={() => showWaitingPanel($ as unknown as PanelFindHost)}>
          <Text color={TEAL} wrap="truncate-end">{note.text}</Text>
        </Button>
      ) : (
        <Box key="band-note" flexShrink={1} minWidth={0}>
          <Text dimColor wrap="truncate-end">{note.text}</Text>
        </Box>
      )}
      {/* Every message can be dismissed; one that still applies comes back only when its situation starts again. */}
      <Button key="band-note-dismiss" plain dimColor label="Dismiss" onPress={() => unsay($, note.until)}>
        <Text dimColor>{' ×'}</Text>
      </Button>
    </Box>
  )
}

/**
 * While the player is hidden: an empty cell beside the prompt that says when this session is on
 * screen, as the player's bar does, since only that session reads its replies aloud and holds the
 * ⌃⌥P key. Not above the prompt: the desktop app frames whatever a mod draws there, so even an
 * empty cell left an empty box. A cell of width 0 here takes no room.
 */
function onScreenCell(resolved: object) {
  const { Box, Client } = resolved as ChipElements as any // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    <Box key="on-screen" width={0} height={1}>
      <Box position="absolute" top={0} left={0} width={1} height={1}>
        <Client key="on-screen-cell" module="./scrub.tsx" width={1} height={1} props={{ elapsed: 0, duration: 0, rate: 1, isPlaying: false, seq: 0, color: TEAL, isDrawn: false, shownColumns: 1 }} />
      </Box>
    </Box>
  )
}

async function drawChip($: EngineInterface, resolved: object, surface: string) {
    const elements = resolved as ChipElements as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const { Box, Button, Client, Text } = elements
    // The terminal draws characters only: there the 〰 glyph stands in for the mark.
    const Svg = surface === 'terminal' ? undefined : elements.Svg
    const el = { ...elements, Svg }
    const isOn = await read($, autoRead)
    const found = await read($, hasSayIt)
    const p = await read($, player)

    const toggle = async () => {
      if (!found) {
        // Look again: SayIt may have been installed since.
        if ((await findVoice($)) !== undefined) await update($, hasSayIt, () => true)
        else await say($ as unknown as StateDollar, GET_SAYIT)
        return
      }
      const turnOn = !(await isAutoReadOn($))
      await setAutoRead($, turnOn)
      // Only what comes next: a reply already playing plays on (⏸ and ■ are for that).
    }

    // The name says it's on: teal when replies are read aloud, grey and struck through when not,
    // the same width either way.
    const label = !found ? '〰 Get SayIt' : isOn ? '〰 SpeakIt' : '〰 SpeakIt (off)'
    const words = found ? 'SpeakIt' : 'Get SayIt'
    const isPlaying = p?.state === 'playing'
    const last = (await read($, lastReply)) ?? ''
    const isWaiting = await read($, waiting)
    const canReplay = found && last !== ''
    const idleShow = await read($, idleShown)
    const link = await read($, panelLink)
    const isPaneOpen = await read($, paneOpen)
    const vs = await read($, voiceShown)
    const note = (await read($, bandNotes)).at(-1)
    const drawn = await read($, bar)
    const choices = await read($, replyChoices)
    const chosen = await read($, chosenReply)
    const idle = () => undefined
    // The time counts on from the anchor alone, never from `player`, so the two cannot part. Each
    // draw hands it the anchor counted on to now, with a seq of its own (see clock.tsx): a Client
    // the surface built anew (a survey gave the band back, a view came back) starts at the right
    // time, not at the anchor's.
    const a = session.anchor
    const now = drawn && a ? countedFrom(a, await $.clock.now()) : 0
    const clockProps: ClockProps = drawn
      ? { elapsed: a ? now : drawn.elapsed, duration: drawn.duration, rate: drawn.rate, isPlaying: drawn.isPlaying, seq: (session.drawSeq += 1) }
      : { elapsed: p ? p.elapsed : 0, duration: p ? p.duration : idleShow.duration, rate: 1, isPlaying: false, seq: (session.drawSeq += 1) }
    const shownBar: Bar = drawn && a ? barFrom(now, drawn) : drawn
    const rest = !p // idle: the same slots, disabled
    const icon = (enabled: boolean) => (enabled ? INK : FADED)
    const slot = await read($, barColumns)
    const barPx = slot === null ? SCRUB_PX : drawnBarPx(slot)
    // SpeakIt Panel's voice skips by paragraph; its bar and time are estimates from the reply's length.
    const byParagraph = voice === 'panel'
    // Short of room, the least needed pieces go first (fit.ts). Off the terminal only: there the
    // glyphs are narrow and the bar gives way as before.
    const pickerShown = !isWaiting && !note && choices.length > 1
    const pickerLabel = choices[0] ? `Latest: ${choices[0].label}` : ''
    const widths: Partial<Record<Piece, number>> = {
      report: ICON_COLUMNS + 1,
      speed: SPEED_COLUMNS + 1,
      bar: SCRUB_COLUMNS / 2 + 1, // at its narrowest: wider, it gives way before anything goes
      time: CLOCK_DRAWN_COLUMNS + 3,
      ...(link !== null ? { panel: ICON_COLUMNS + 1 } : {}),
      sayit: ICON_COLUMNS + 1,
      ...(vs.speaker ? { voice: Math.ceil((ICON_PX + vs.speaker.length * 7.5) / CELL_PX) + 2 } : {}),
      ...(pickerShown ? { picker: Math.ceil((pickerLabel.length * 7) / CELL_PX) + 5 } : {}),
    }
    const out = Svg ? leftOut(await read($, bandRoom), KEPT_COLUMNS, widths) : new Set<Piece>()
    const has = (piece: Piece) => !out.has(piece)
    // What decides the bar's room, apart from the bar itself: when it changes, the bar may widen anew.
    const layout = JSON.stringify([await read($, bandRoom), [...out], Object.values(widths), pickerShown && pickerLabel, note?.text ?? '', isWaiting])
    if (layout !== barLayout) {
      barLayout = layout
      Object.assign(barWidths, newWidths())
    }
    return (
      <Box flexDirection="row" alignItems="center" columnGap="xs">
        {/* As wide as the band: it says how much room there is. Two rows down, clear of the controls: a
            region takes the pointer, and lying among them it left their hovers only a rim to light. */}
        {Svg && (
          <Box key="room-slot" position="absolute" top={2} left={0} width="100%" height={1}>
            <Client key="room" module="./room.tsx" width="100%" height={1} props={{ known: await read($, bandRoom) }} />
          </Box>
        )}
        {/* The mark and the name are one switch: either press flips auto-read. Off, the bubble goes
            grey and flat and the name grey; nothing changes width, so the controls never move. */}
        {Svg ? (
          <IconButton
            el={el}
            id="auto-read"
            label={label}
            alt={isPlaying ? 'SpeakIt, reading aloud' : 'SpeakIt'}
            svg={wordmarkSvg(isPlaying, !found || isOn)}
            glyph=""
            dim={!found || !isOn}
            onPress={toggle}
            columns={WORDMARK_COLUMNS}
            hoverSpaces={WORDMARK_HOVER}
            px={WORDMARK_PX}
          />
        ) : (
          <Button key="auto-read" plain dimColor={!found || !isOn} label={label} onPress={toggle}>
            <Text color={found && isOn ? TEAL : undefined}>{`〰 ${words}`}</Text>
          </Button>
        )}
        {/* A mini podcast player, its slots fixed: back 10, play or pause, stop, ahead 10, the bar
            (click to seek), elapsed of total, speed. Idle, every slot stays, disabled but ▶,
            which reads the last reply again. */}
        <Box key="player" flexDirection="row" alignItems="center" minWidth={0} flexShrink={BAR_SHRINK}>
          <IconButton
            el={el}
            id="back"
            label={byParagraph ? 'Previous paragraph' : 'Back 10 seconds'}
            svg={byParagraph ? paragraphIconSvg('back', icon(!rest)) : skipIconSvg('back', icon(!rest))}
            glyph={byParagraph ? '⏮' : '↺10'}
            dim={rest}
            onPress={rest ? idle : byParagraph ? () => skipParagraph($, -1) : () => skipBy($, -SKIP_S)}
          />
          <IconButton
            el={el}
            id="play-pause"
            label={isPlaying ? PAUSE : PLAY}
            svg={playIconSvg(isPlaying, icon(!rest || canReplay))}
            glyph={isPlaying ? PAUSE : PLAY}
            tip
            dim={rest && !canReplay}
            onPress={rest ? (canReplay ? () => readAloud($, last, true) : idle) : () => togglePause($)}
          />
          <IconButton
            el={el}
            id="stop"
            label="Stop"
            svg={stopIconSvg(icon(!rest))}
            glyph={STOP}
            dim={rest}
            onPress={rest ? idle : () => stopReading($)}
          />
          <IconButton
            el={el}
            id="ahead"
            label={byParagraph ? 'Next paragraph' : 'Ahead 10 seconds'}
            svg={byParagraph ? paragraphIconSvg('ahead', icon(!rest)) : skipIconSvg('ahead', icon(!rest))}
            glyph={byParagraph ? '⏭' : '10↻'}
            dim={rest}
            onPress={rest ? idle : byParagraph ? () => skipParagraph($, 1) : () => skipBy($, SKIP_S)}
          />
          {/* The terminal's spacer; elsewhere the centred bar's own slot is the gap (even with the time's). */}
          {!Svg && <Text>{'  '}</Text>}
          {/* The first to give way when the band is short of room: it narrows, then goes at half. */}
          {/* Left out, it keeps one cell: its slot still says when this session is on screen (⌃⌥P). */}
          <Box key="bar" width={has('bar') ? SCRUB_COLUMNS : 1} minWidth={0} flexShrink={BAR_SHRINK} overflow="hidden" height={1} alignItems="center" justifyContent={Svg ? 'center' : undefined}>
            {Svg && has('bar') && barPx > 0 && <Svg source={barSvg(shownBar, barPx)} alt="Progress" width={barPx} height={ICON_PX} />}
            {/* As wide as the slot, so the slot inside measures the room the bar has. */}
            <Box key="bar-hit" position="absolute" left={0} width="100%" height={1}>
              <Client
                key="scrub"
                module="./scrub.tsx"
                width="100%"
                height={1}
                props={{
                  ...clockProps, // on the terminal it counts on from the anchor, as the time does
                  color: TEAL,
                  isDrawn: !Svg, // off the terminal the Svg beneath draws the bar
                  shownColumns: slot, // the width the drawn bar was sized to, so the slot can correct it
                }}
              />
            </Box>
          </Box>
          {has('time') && <Text>{'  '}</Text>}
          {/* Counts on by itself between anchors: no redraw of the band each second. */}
          {has('time') && (
            <Client
              key="clock"
              module="./clock.tsx"
              width={Svg ? CLOCK_DRAWN_COLUMNS : CLOCK_COLUMNS}
              height={1}
              props={clockProps}
            />
          )}
          {/* The terminal's time is monospace and fills its slot; elsewhere the slot's end is the gap. */}
          {!Svg && <Text>{'  '}</Text>}
          {!has('speed') ? null : Svg ? (
            <IconButton
              el={el}
              id="speed"
              label={formatRate(p ? p.rate : idleShow.rate)}
              alt={`Speed ${formatRate(p ? p.rate : idleShow.rate)}`}
              svg={speedSvg(p ? p.rate : idleShow.rate)}
              glyph=""
              onPress={rest ? () => chooseIdleRate($) : () => chooseRate($)}
              columns={SPEED_COLUMNS}
              hoverSpaces={SPEED_HOVER}
              px={SPEED_PX}
            />
          ) : (
            <Button key="speed" plain label={formatRate(p ? p.rate : idleShow.rate)} onPress={rest ? () => chooseIdleRate($) : () => chooseRate($)}>
              <Text size="footnote" weight="semibold">{formatRate(p ? p.rate : idleShow.rate)}</Text>
            </Button>
          )}
        </Box>
        {/* SayIt: teal while it is on. A click starts it when it isn't running (even if the head
            hadn't caught up yet), or, not installed, opens sayit.sh. */}
        {Svg && has('sayit') && (
          <IconButton
            el={el}
            id="sayit"
            label={vs.sayIt === 'on' ? 'SayIt is on' : vs.sayIt === 'missing' ? 'Get SayIt at sayit.sh' : 'Start SayIt'}
            svg={sayItIconSvg(vs.sayIt === 'on' ? TEAL : INK)}
            glyph=""
            onPress={() => startSayIt($ as unknown as Parameters<typeof startSayIt>[0])}
          />
        )}
        {/* SpeakIt Panel: opens it, or sets one up. Not drawn without the artifact tools (the terminal). */}
        {link !== null && has('panel') &&
          (link === '' ? (
            <IconButton el={el} id="open-panel" label="Set up SpeakIt Panel" svg={panelIconSvg(INK)} glyph="▤" onPress={() => openPanel($ as unknown as Parameters<typeof openPanel>[0])} />
          ) : (
            <IconButton el={el} id="open-panel" label={isPaneOpen ? 'Close SpeakIt Panel' : 'Open SpeakIt Panel'} svg={panelIconSvg(isPaneOpen ? TEAL : INK)} glyph="▤" onPress={() => openPanel($ as unknown as Parameters<typeof openPanel>[0])} />
          ))}
        {/* The voice that reads the next reply, or the one reading now. */}
        {vs.speaker && has('voice') && (
          <Box key="voice-name" flexDirection="row" alignItems="center" marginRight={1}>
            {Svg ? <Svg source={speakerIconSvg(INK)} alt={`Voice: ${vs.speaker}`} width={ICON_PX} height={ICON_PX} /> : <Text dimColor>♪</Text>}
            <Text dimColor>{` ${vs.speaker}`}</Text>
          </Box>
        )}
        {/* Report a problem: puts the /speakit bug request in the prompt box, for the person to send. */}
        {has('report') && <IconButton
          el={el}
          id="report"
          label="Report a SpeakIt problem"
          svg={flagIconSvg(FADED)}
          glyph="⚑"
          dim
          onPress={async () => say($, await reportBug($))}
        />}
        {/* Right of the flag, so what shows here moves nothing to its left. A message takes the
            picker's place while it shows. */}
        {pickerShown && has('picker') && (
          <ReplyPicker el={el} choices={choices} value={chosen ?? choices[0]!.value} onPick={value => pickReply($, value)} />
        )}
        <Messages el={el} action={isPlaying ? 'Pause' : 'Play'} isWaiting={isWaiting} onPlay={canReplay ? () => readAloud($, last, true) : idle} />
        {/* What a toast would say, kept in the band's free space until it no longer applies. */}
        {note && noteLine($, el, note)}
      </Box>
    )
}
