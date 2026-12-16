import { expect, test } from 'claude-code/testing'

import { LINE_MAX, LIVE_MS, estimate, isLive, toLines } from '../hooks/panel'
import type { Presence } from '../hooks/panel'

const words = (s: string) => s.split(/\s+/).filter(w => w !== '')

test('short paragraphs stay one line each', () => {
  expect(toLines('A.\n\nB.')).toEqual(['A.', 'B.'])
  expect(toLines('\n\n  One line.  \n\n\n\nTwo\nlines.\n\n')).toEqual(['One line.', 'Two\nlines.'])
  expect(toLines('   ')).toEqual([])
})

test('a long paragraph splits at sentence ends under the cap', () => {
  const sentence = (i: number) => `Sentence number ${i} says a little about the build and why it matters here.`
  const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(' ')
  expect(text.length).toBeGreaterThan(LINE_MAX * 2)
  const lines = toLines(text)
  expect(lines.length).toBeGreaterThan(2)
  for (const line of lines) {
    expect(line.length).toBeLessThanOrEqual(LINE_MAX)
    expect(line.endsWith('here.')).toBe(true) // cut between sentences, never inside one
  }
  expect(words(lines.join(' '))).toEqual(words(text))
})

test('a 5,000-character sentence with no punctuation still splits, losing nothing', () => {
  const text = Array.from({ length: 1000 }, (_, i) => `w${i % 10}x`).join(' ').slice(0, 5000)
  const lines = toLines(text)
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(LINE_MAX)
  expect(words(lines.join(' '))).toEqual(words(text))

  // One unbroken run (a pasted hash or log token): cut hard at the cap, every character kept.
  const blob = 'a'.repeat(4000)
  const cut = toLines(blob)
  expect(cut.map(l => l.length)).toEqual([LINE_MAX, LINE_MAX, 400])
  expect(cut.join('')).toBe(blob)
})

test('presence is live only when fresh and not closed', () => {
  const now = 1_000_000
  const p = (seenAgo: number, state: Presence['state'] = 'listening'): Presence => ({ armedAt: 0, seenAt: now - seenAgo, state })
  expect(LIVE_MS).toBe(90_000)
  expect(isLive(p(89_000), now)).toBe(true)
  expect(isLive(p(91_000), now)).toBe(false)
  expect(isLive(p(1_000, 'closed'), now)).toBe(false)
  expect(isLive(p(1_000, 'reading'), now)).toBe(true)
  expect(isLive(undefined, now)).toBe(false)
})

test('the estimate walks the lines at 15 characters a second, scaled by rate', () => {
  const lines = ['a'.repeat(150), 'b'.repeat(150)]
  const at1 = estimate(lines, 1, 12_000)
  expect(at1.duration).toBe(20)
  expect(at1.elapsed).toBe(12)
  expect(at1.line).toBe(1)
  expect(at1.chunks.map(c => [c.audioStart, c.audioEnd])).toEqual([[0, 10], [10, 20]])

  const fast = estimate(lines, 1.5, 6_700) // 10.05 s of 1× audio
  expect(fast.line).toBe(1)
  expect(estimate(lines, 1.5, 6_600).line).toBe(0) // 9.9 s

  const done = estimate(lines, 1, 60_000)
  expect(done.elapsed).toBe(20)
  expect(done.line).toBe(1)
})

test('the estimate’s chunks index the lines joined as paragraphs', () => {
  const lines = ['One.', 'Two three.']
  const { chunks } = estimate(lines, 1, 0)
  const text = lines.join('\n\n')
  expect(chunks.map(c => text.slice(c.textStart, c.textEnd))).toEqual(lines)
})
