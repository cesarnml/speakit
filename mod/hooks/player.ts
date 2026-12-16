// The arithmetic behind the hint-line player: sentences, times and the progress bar. Pure, so it is
// tested without SayIt. SayIt reports chunks of a few sentences each, with where each starts in the
// text and in the audio; a sentence inside a chunk is placed by its share of the chunk's characters.

import type { Chunk, Playback } from './sayit'

export const RATES = [1, 1.5, 2]
export const SEGMENTS = 10
export const BACK_GRACE_S = 1.5 // "previous" within this long of a sentence's start goes to the one before

/** The speed after `rate` in the cycle of `rates`; 1× from any rate off the cycle. */
export function nextRate(rate: number, rates: readonly number[] = RATES): number {
  const i = rates.findIndex(r => Math.abs(r - rate) < 0.01)
  return i === -1 ? 1 : (rates[(i + 1) % rates.length] ?? 1)
}

export function formatRate(rate: number): string {
  return `${Number(rate.toFixed(2))}×`
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Where each sentence starts in `text`, the first always at 0. */
export function sentenceStarts(text: string): number[] {
  const starts = [0]
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*\s+|\n+/g)) {
    const at = (m.index ?? 0) + m[0].length
    if (at < text.length && at > (starts.at(-1) ?? 0)) starts.push(at)
  }
  return starts
}

/** The audio time character `c` is spoken at; undefined while its chunk is not generated yet. */
export function timeAtChar(chunks: readonly Chunk[], c: number): number | undefined {
  for (const k of chunks) {
    if (c < k.textStart) return k.audioStart // in the gap before this chunk
    if (c < k.textEnd) {
      const share = (c - k.textStart) / Math.max(1, k.textEnd - k.textStart)
      return k.audioStart + share * (k.audioEnd - k.audioStart)
    }
  }
  return undefined
}

/** The character being spoken at audio time `t`. */
export function charAtTime(chunks: readonly Chunk[], t: number): number {
  for (const k of chunks) {
    if (t < k.audioStart) return k.textStart
    if (t < k.audioEnd) {
      const share = (t - k.audioStart) / Math.max(1e-6, k.audioEnd - k.audioStart)
      return Math.floor(k.textStart + share * (k.textEnd - k.textStart))
    }
  }
  return chunks.at(-1)?.textEnd ?? 0
}

/** The start of the sentence being spoken at `t`, as a character and an audio time. */
export function sentenceAt(p: Playback, t: number): { char: number; time: number } {
  const c = charAtTime(p.chunks, t)
  const char = sentenceStarts(p.text).filter(s => s <= c).at(-1) ?? 0
  // Past what is generated, a sentence starts where the generated audio ends.
  return { char, time: timeAtChar(p.chunks, char) ?? p.chunks.at(-1)?.audioEnd ?? 0 }
}

/**
 * The start of the word being spoken at `t`, as a character and an audio time: where a re-speak
 * (a new speed, a seek into an earlier part) picks up, so it repeats at most the word in progress.
 */
export function wordAt(p: Pick<Playback, 'text' | 'chunks'>, t: number): { char: number; time: number } {
  const c = Math.min(charAtTime(p.chunks, t), p.text.length)
  let char = c
  while (char > 0 && !/\s/.test(p.text[char - 1] ?? '')) char--
  return { char, time: timeAtChar(p.chunks, char) ?? p.chunks.at(-1)?.audioEnd ?? 0 }
}

/** Where "previous sentence" goes from `t`: this sentence's start, or the one before near it. */
export function previousTime(p: Playback, t: number): number {
  const times = sentenceTimes(p)
  const current = times.filter(s => s <= t + 0.05).at(-1) ?? 0
  if (t - current > BACK_GRACE_S) return current
  return times.filter(s => s < current - 0.05).at(-1) ?? 0
}

/** Where "next sentence" goes from `t`; undefined on the last sentence or past what is generated. */
export function nextTime(p: Playback, t: number): number | undefined {
  return sentenceTimes(p).find(s => s > t + 0.05)
}

function sentenceTimes(p: Playback): number[] {
  return sentenceStarts(p.text)
    .map(c => timeAtChar(p.chunks, c))
    .filter((s): s is number => s !== undefined)
}

/** How many of the bar's segments are lit at `elapsed` of `duration`. */
export function litSegments(elapsed: number, duration: number): number {
  if (duration <= 0) return 0
  return Math.round(Math.min(1, Math.max(0, elapsed / duration)) * SEGMENTS)
}

/** The time segment `i` of the bar seeks to. */
export function segmentTime(i: number, duration: number): number {
  return (Math.max(0, Math.min(SEGMENTS - 1, i)) / SEGMENTS) * duration
}
