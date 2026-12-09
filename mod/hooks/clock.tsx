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

/**
 * A counter's memory. `run` is shared by every state the counter sets and moved on by its timer in
 * place: the timer counts every quarter second but asks for a redraw only when what is shown
 * changes. `base` is where `run.ms` stood when the anchor was set.
 */
export type CountState = { seq: number; isPlaying: boolean; base: number; run: { ms: number; props: Anchor; shows: (elapsed: number) => number; shown: number } }

type CountSurface = {
  state: CountState | undefined
  setState: (next: CountState) => void
  every: (ms: number, fn: () => void) => unknown
}

const TICK_MS = 250 // an anchor lands anywhere in a tick, so the time is at most this late (times the speed)

function countedAt(s: CountState): number {
  const p = s.run.props
  const run = s.isPlaying ? ((s.run.ms - s.base) / 1000) * p.rate : 0
  return Math.min(p.duration, Math.max(0, p.elapsed + run))
}

/**
 * Where the reply is now: the anchor counted on at the playing speed, up to its end. `shows` turns
 * a time into what is drawn of it (a whole second, a filled cell); a redraw is asked for only when
 * that changes, and only while playing, so a paused or idle counter asks for none.
 */
export function countOn(props: Anchor, surface: CountSurface, shows: (elapsed: number) => number = Math.floor): number {
  let s = surface.state
  if (s === undefined) {
    s = { seq: props.seq, isPlaying: props.isPlaying, base: 0, run: { ms: 0, props, shows, shown: Number.NaN } }
    surface.setState(s)
    surface.every(TICK_MS, () => {
      const cur = surface.state
      if (!cur?.isPlaying) return
      cur.run.ms += TICK_MS
      if (cur.run.shows(countedAt(cur)) !== cur.run.shown) surface.setState({ ...cur })
    })
  } else if (s.seq !== props.seq || s.isPlaying !== props.isPlaying) {
    s = { seq: props.seq, isPlaying: props.isPlaying, base: s.run.ms, run: s.run } // anchored anew
    surface.setState(s)
  }
  s.run.props = props // the timer reads the latest draw's, as a resized bar's cells
  s.run.shows = shows
  const elapsed = countedAt(s)
  s.run.shown = shows(elapsed)
  return elapsed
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
