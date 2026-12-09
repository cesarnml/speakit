import type { ClientModule } from 'claude-code'
import { formatTime } from './player'

/**
 * The player's "elapsed / total", counting on by itself. The plugin hands it a position only when
 * the reading's clock is anchored anew (a start, a pause, a seek, a new speed, or SayIt's word
 * drifting from ours); between, this counts the seconds on the surface's own frame clock, so the
 * band is not redrawn each second to move the time (which made every hover flicker).
 */
export type ClockProps = {
  elapsed: number // reply seconds at the anchor
  duration: number // the reply's length, in seconds
  rate: number // how fast the reply's time runs while it plays
  isPlaying: boolean
  seq: number // the anchor: a new one restarts the count
}

type ClockState = { seq: number; count: number; base: number; isPlaying: boolean }

export const CLOCK_COLUMNS = 12

const Clock: ClientModule<ClockProps, ClockState> = (props, surface) => {
  const { Text } = surface.elements
  const s = surface.state
  if (s === undefined) {
    surface.setState({ seq: props.seq, count: 0, base: 0, isPlaying: props.isPlaying })
    // Ticks only while playing; a paused or idle clock asks for no redraw.
    surface.every(1000, () => {
      const cur = surface.state
      if (cur?.isPlaying) surface.setState({ ...cur, count: cur.count + 1 })
    })
  } else if (s.seq !== props.seq || s.isPlaying !== props.isPlaying) {
    surface.setState({ seq: props.seq, count: s.count, base: s.count, isPlaying: props.isPlaying }) // anchored anew
  }
  const ticks = s && s.seq === props.seq ? s.count - s.base : 0
  const run = props.isPlaying ? ticks * props.rate : 0
  const elapsed = Math.min(props.duration, Math.max(0, props.elapsed + run))
  return (
    <Text dimColor>
      {formatTime(elapsed)} / {formatTime(Math.ceil(props.duration))}
    </Text>
  )
}

export default Clock
