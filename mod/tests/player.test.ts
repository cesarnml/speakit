import { expect, test } from 'claude-code/testing'

import {
  charAtTime,
  formatRate,
  preview,
  formatTime,
  litSegments,
  nextRate,
  nextTime,
  previousTime,
  segmentTime,
  sentenceAt,
  sentenceStarts,
  timeAtChar,
} from '../hooks/player'
import { parsePlayback } from '../hooks/sayit'
import type { Playback } from '../hooks/sayit'

// SayIt's own report for a real reply (0.4, Kokoro), cut down: two chunks with a gap between.
const REAL = JSON.stringify({
  playback: {
    state: 'playing',
    elapsed: 1.27,
    estimatedDuration: 10.242,
    generatedDuration: 10.242,
    rate: 1,
    spokenText:
      'First sentence is here. Second one follows, a bit longer than the first. Third! And a fourth question?\nA new paragraph starts here. It has two sentences.',
    spokenChunks: [
      { textStart: 0, textEnd: 72, audioStart: 0, audioEnd: 4.8 },
      { textStart: 73, textEnd: 153, audioStart: 4.79, audioEnd: 10.242 },
    ],
  },
})

/** Rounded to tenths, to compare times. */
const r1 = (n: number | undefined) => (n === undefined ? n : Math.round(n * 10) / 10)

const real = () => parsePlayback(REAL) as Playback

test('reads SayIt’s status report', () => {
  expect(real()).toMatchObject({ state: 'playing', elapsed: 1.27, duration: 10.242, rate: 1 })
  expect(real().chunks.length).toBe(2)
  expect(parsePlayback('nope')).toBeUndefined()
  expect(parsePlayback('{"playback":{"state":"idle"}}')).toMatchObject({ state: 'idle', chunks: [], text: '', rate: 1 })
})

test('finds sentence starts, after punctuation and line breaks', () => {
  expect(sentenceStarts(real().text)).toEqual([0, 24, 73, 80, 103, 132])
  expect(sentenceStarts('')).toEqual([0])
  expect(sentenceStarts('No end mark')).toEqual([0])
  expect(sentenceStarts('He said "go." Then left.')).toEqual([0, 14])
})

test('maps characters to times and back, within and between chunks', () => {
  const { chunks } = real()
  expect(timeAtChar(chunks, 0)).toBe(0)
  expect(r1(timeAtChar(chunks, 36))).toBe(2.4)
  expect(timeAtChar(chunks, 72)).toBe(4.79) // the gap between chunks: the next one's start
  expect(timeAtChar(chunks, 200)).toBeUndefined()
  expect(charAtTime(chunks, 2.4)).toBe(36)
  expect(charAtTime(chunks, 99)).toBe(153)
})

test('previous and next sentence', () => {
  const p = real()
  expect(r1(nextTime(p, 0))).toBe(1.6) // char 24
  expect(nextTime(p, 4.79)).toBeGreaterThan(4.79)
  expect(nextTime(p, 10)).toBeUndefined()
  expect(r1(previousTime(p, 3.5))).toBe(1.6) // well into "Second one…": its start
  expect(previousTime(p, 1.7)).toBe(0) // just past its start: the one before
  expect(previousTime(p, 0.5)).toBe(0)
  expect(previousTime(p, 2.6)).toBe(0) // 1 s past its start, inside the 1.5 s grace
  expect(r1(previousTime(p, 3.2))).toBe(1.6) // 1.6 s past: outside it
  expect(sentenceAt(p, 3.5).char).toBe(24)
  expect(r1(sentenceAt(p, 3.5).time)).toBe(1.6)
})

test('speeds, times and the bar', () => {
  expect([1, 1.25, 1.5, 2, 0.75].map(nextRate)).toEqual([1.25, 1.5, 2, 0.75, 1])
  expect(nextRate(1.1)).toBe(1)
  expect([1, 1.25, 0.75, 2].map(formatRate)).toEqual(['1×', '1.25×', '0.75×', '2×'])
  expect([0, 9.9, 61, 3600].map(formatTime)).toEqual(['0:00', '0:09', '1:01', '60:00'])
  expect(litSegments(0, 0)).toBe(0)
  expect(litSegments(5, 10)).toBe(5)
  expect(litSegments(3.6, 10)).toBe(4)
  expect(litSegments(20, 10)).toBe(10)
  expect(segmentTime(0, 10)).toBe(0)
  expect(segmentTime(9, 10)).toBe(9)
})

test('preview gives a reply’s first sentence, markdown dropped, cut at the limit', () => {
  expect(preview('**Done.** The rest follows.')).toBe('Done.')
  expect(preview('See [the doc](https://x.y) and `code` here')).toBe('See the doc and code here')
  expect(preview('a'.repeat(80), 20)).toBe(`${'a'.repeat(19)}…`)
})
