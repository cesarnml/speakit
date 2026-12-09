import type { ClientModule } from 'claude-code'
import { countOn } from './clock'
import type { Anchor, CountState } from './clock'

/**
 * What the player hands the bar: the reading's anchor (as the clock gets it), the colour of what is
 * played, and whether this draws the bar at all. On the terminal it counts on by itself between
 * anchors, as the clock does, so steady playback needs no redraw of the band.
 */
export type ScrubProps = Anchor & { color: string; isDrawn?: boolean; inset?: number }

/** Off the terminal the bar only remembers whether its window had the focus at its last draw. */
type FocusState = { isFocused: boolean }

/** The bar's width when the surface has not laid it out yet. */
export const SCRUB_COLUMNS = 16

/** The unplayed part's fill: a quiet grey that reads on light and dark. */
const TRACK = '#8A8F9855'

/**
 * The player's progress bar: one solid bar of filled cells, the played part in the accent colour,
 * the rest a quiet track. Cells, not line glyphs, so it keeps its width and never wraps. A click
 * anywhere on it posts `{ seek }`, the fraction of the reply to move to.
 */
const Scrub: ClientModule<ScrubProps, CountState | FocusState> = (props, surface) => {
  const { Box } = surface.elements
  const columns = surface.columns > 0 ? surface.columns : SCRUB_COLUMNS
  surface.onPointer(e => {
    if (e.type !== 'down' || (e.button !== undefined && e.button !== 'left')) return
    const x = e.fine?.x ?? e.x + 0.5
    // Off the terminal the drawn bar is centred in the slot, `inset` cells short of each end.
    const inset = Math.min(columns / 4, Math.max(0, props.inset ?? 0))
    surface.post({ seek: Math.min(1, Math.max(0, (x - inset) / (columns - 2 * inset))) })
  })
  // Off the terminal an Svg beneath draws the bar and glides it; this only takes the clicks, and
  // counts nothing. It also says when its session is on screen (drawn, or its window focused
  // again), so that session holds the ⌃⌥P key.
  if (props.isDrawn === false) {
    const was = surface.state as FocusState | undefined
    if (was?.isFocused !== surface.isWindowFocused) {
      if (surface.isWindowFocused) surface.post({ shown: true })
      surface.setState({ isFocused: surface.isWindowFocused })
    }
    return <Box width={columns} height={1} />
  }
  const cells = (t: number) => (props.duration > 0 && Number.isFinite(t) ? Math.round(Math.min(1, Math.max(0, t / props.duration)) * columns) : 0)
  const counting = surface as Parameters<typeof countOn>[1] // the terminal's state is always a count
  const played = cells(countOn(props, counting, cells)) // redrawn only when a cell fills
  return (
    <Box mono flexDirection="row" width={columns} height={1}>
      {played > 0 && <Box width={played} height={1} backgroundColor={props.color} />}
      {played < columns && <Box width={columns - played} height={1} backgroundColor={TRACK} />}
    </Box>
  )
}

export default Scrub
