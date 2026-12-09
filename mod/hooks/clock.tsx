import type { ClientModule } from 'claude-code'
import { formatTime } from './player'

/**
 * The player's "elapsed / total", counting on by itself. The plugin hands it a position only when
 * the reading's clock is anchored anew (a start, a pause, a seek, a new speed, or SayIt's word
 * drifting from ours); between, this counts the seconds on the surface's own frame clock, so the
 * band is not redrawn each second to move the time (which made every hover flicker).
 */
export type ClockProps = Anchor

/**
 * Where the reply was at an anchor, and how its time runs from there. Every anchor brings a new
 * `seq`: a counter keeps its count across draws with the same `seq`, so a new `elapsed` handed
 * with an old `seq` would have the old count added to it.
 */
export type Anchor = {
  elapsed: number // reply seconds at the anchor
  duration: number // the reply's length, in seconds
  rate: number // how fast the reply's time runs while it plays
  isPlaying: boolean
  seq: number // the anchor: a new one restarts the count
}

export type CountState = { seq: number; count: number; base: number; isPlaying: boolean }

type CountSurface = {
  state: CountState | undefined
  setState: (next: CountState) => void
  every: (ms: number, fn: () => void) => unknown
}

/**
 * Where the reply is now: the anchor counted on a second at a time, at the playing speed, up to
 * its end. Ticks only while playing; a paused or idle counter asks for no redraw.
 */
export function countOn(props: Anchor, surface: CountSurface): number {
  const s = surface.state
  if (s === undefined) {
    surface.setState({ seq: props.seq, count: 0, base: 0, isPlaying: props.isPlaying })
    surface.every(1000, () => {
      const cur = surface.state
      if (cur?.isPlaying) surface.setState({ ...cur, count: cur.count + 1 })
    })
  } else if (s.seq !== props.seq || s.isPlaying !== props.isPlaying) {
    surface.setState({ seq: props.seq, count: s.count, base: s.count, isPlaying: props.isPlaying }) // anchored anew
  }
  const ticks = s && s.seq === props.seq && s.isPlaying === props.isPlaying ? s.count - s.base : 0
  const run = props.isPlaying ? ticks * props.rate : 0
  return Math.min(props.duration, Math.max(0, props.elapsed + run))
}

export const CLOCK_COLUMNS = 12

const Clock: ClientModule<ClockProps, CountState> = (props, surface) => {
  const { Text } = surface.elements
  const elapsed = countOn(props, surface)
  return (
    <Text dimColor>
      {formatTime(elapsed)} / {formatTime(Math.ceil(props.duration))}
    </Text>
  )
}

export default Clock
