import { expect, test } from 'claude-code/testing'

import Clock from '../hooks/clock'
import type { ClockProps } from '../hooks/clock'

// A stand-in surface: its state, one timer, and the Text the clock draws.
function surface() {
  const s = {
    state: undefined as unknown,
    timers: [] as (() => void)[],
    sets: 0,
    elements: { Text: 'Text' },
    setState(next: unknown) {
      s.state = next
      s.sets++
    },
    every(_ms: number, fn: () => void) {
      s.timers.push(fn)
      return () => undefined
    },
  }
  return s
}
type Node = { children: unknown[] }
const shown = (node: unknown) => ((node as Node).children.flat(9) as unknown[]).join('')
const draw = (props: ClockProps, s: ReturnType<typeof surface>) => shown(Clock(props, s as never))
// A second of the frame clock: the clock's timer fires every quarter second.
const tick = (s: ReturnType<typeof surface>) => {
  for (let i = 0; i < 4; i++) s.timers.forEach(f => f())
}

test('the clock counts on from its anchor each second, at the playing speed, up to the end', () => {
  const s = surface()
  const props: ClockProps = { elapsed: 3, duration: 6.8, rate: 2, isPlaying: true, seq: 1 }
  expect(draw(props, s)).toBe('0:03 / 0:07')
  expect(s.timers).toHaveLength(1) // one timer, started once
  tick(s)
  expect(draw(props, s)).toBe('0:05 / 0:07')
  tick(s)
  tick(s)
  expect(draw(props, s)).toBe('0:06 / 0:07') // held at the end (6.8 s)
  expect(s.timers).toHaveLength(1)
})

test('paused or idle, the clock asks for no redraw', () => {
  const s = surface()
  draw({ elapsed: 2, duration: 10, rate: 1, isPlaying: false, seq: 1 }, s)
  const sets = s.sets
  tick(s)
  tick(s)
  expect(s.sets).toBe(sets)
  expect(draw({ elapsed: 2, duration: 10, rate: 1, isPlaying: false, seq: 1 }, s)).toBe('0:02 / 0:10')
})

test('a new anchor restarts the count from the position it brings', () => {
  const s = surface()
  draw({ elapsed: 0, duration: 60, rate: 1, isPlaying: true, seq: 1 }, s)
  tick(s)
  tick(s)
  expect(draw({ elapsed: 0, duration: 60, rate: 1, isPlaying: true, seq: 1 }, s)).toBe('0:02 / 1:00')
  const next: ClockProps = { elapsed: 30, duration: 60, rate: 1, isPlaying: true, seq: 2 } // a seek
  expect(draw(next, s)).toBe('0:30 / 1:00')
  tick(s)
  expect(draw(next, s)).toBe('0:31 / 1:00')
})

test('a pause or resume with the same anchor restarts the count from the position handed', async () => {
  const s = surface()
  const running: ClockProps = { elapsed: 4, duration: 60, rate: 1, isPlaying: true, seq: 1 }
  draw(running, s)
  tick(s)
  tick(s)
  expect(draw(running, s)).toBe('0:06 / 1:00')
  expect(draw({ ...running, elapsed: 6, isPlaying: false }, s)).toBe('0:06 / 1:00') // held, the ticks not added again
  tick(s)
  expect(draw({ ...running, elapsed: 6 }, s)).toBe('0:06 / 1:00') // resumed from 6, not 6 plus the old ticks
  tick(s)
  expect(draw({ ...running, elapsed: 6 }, s)).toBe('0:07 / 1:00')
})

test('a new elapsed with the same seq keeps the old count: every new position needs a new seq', async () => {
  const s = surface()
  draw({ elapsed: 0, duration: 60, rate: 1, isPlaying: true, seq: 1 }, s)
  tick(s)
  tick(s)
  tick(s)
  // The plugin never does this (the band takes the clock's props from the anchor alone); this is why.
  expect(draw({ elapsed: 30, duration: 60, rate: 1, isPlaying: true, seq: 1 }, s)).toBe('0:33 / 1:00')
  expect(draw({ elapsed: 30, duration: 60, rate: 1, isPlaying: true, seq: 2 }, s)).toBe('0:30 / 1:00')
})

// A quarter second of the frame clock.
const quarter = (s: ReturnType<typeof surface>) => s.timers.forEach(f => f())

test('playing, the clock asks for a redraw once a second, not each quarter', async () => {
  const s = surface()
  const props: ClockProps = { elapsed: 0, duration: 60, rate: 1, isPlaying: true, seq: 1 }
  draw(props, s)
  const sets = s.sets
  tick(s)
  expect(s.sets).toBe(sets + 1)
  expect(draw(props, s)).toBe('0:01 / 1:00')
})

test('an anchor set late in a second is at most a quarter second behind, never a second ahead', async () => {
  const s = surface()
  draw({ elapsed: 0, duration: 60, rate: 2, isPlaying: true, seq: 1 }, s)
  quarter(s)
  quarter(s)
  quarter(s)
  const next: ClockProps = { elapsed: 10, duration: 60, rate: 2, isPlaying: true, seq: 2 }
  expect(draw(next, s)).toBe('0:10 / 1:00')
  quarter(s) // the old second's last quarter: half a second at 2×
  expect(draw(next, s)).toBe('0:10 / 1:00')
  quarter(s)
  expect(draw(next, s)).toBe('0:11 / 1:00')
})
