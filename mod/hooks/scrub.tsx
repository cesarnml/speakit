import type { ClientModule } from 'claude-code'
import { countOn } from './clock'
import type { Anchor, CountState } from './clock'

/**
 * What the player hands the bar: the reading's anchor (as the clock gets it), the colour of what is
 * played, and whether this draws the bar at all. On the terminal it counts on by itself between
 * anchors, as the clock does, so steady playback needs no redraw of the band.
 */
export type ScrubProps = Anchor & { color: string; isDrawn?: boolean; shownColumns?: number | null }

/** Off the terminal the bar only remembers whether its window had the focus at its last draw. */
type FocusState = { isFocused: boolean }

/** The bar's width when the band has room; it gives way first when the band is short of it. */
export const SCRUB_COLUMNS = 16
export const SCRUB_PX = 128 // the drawn bar at full width, centred in its SCRUB_COLUMNS cells
export const CELL_PX = 9 // a desktop cell, about
const SCRUB_GAP_PX = (SCRUB_COLUMNS * CELL_PX - SCRUB_PX) / 2 // either side of the drawn bar

/**
 * The drawn bar's width in a slot of `columns` cells: full while it fits, narrower as the slot
 * narrows, and 0 (gone) below half its full width, where it is too short to aim a click at.
 */
export function drawnBarPx(columns: number): number {
  if (columns < SCRUB_COLUMNS / 2) return 0
  return Math.max(0, Math.min(SCRUB_PX, Math.round(columns * CELL_PX - 2 * SCRUB_GAP_PX)))
}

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
    if (columns < SCRUB_COLUMNS / 2) return // gone: nothing to aim at
    const x = e.fine?.x ?? e.x + 0.5
    // Off the terminal the drawn bar is centred in the slot, `inset` cells short of each end.
    const inset = props.isDrawn === false ? Math.max(0, (columns - drawnBarPx(columns) / CELL_PX) / 2) : 0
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
    // The band sizes the drawn bar to the room this slot has, and drops it when that is too little.
    // It says what it last heard in `shownColumns`: on any draw (a resize, a redraw of the band)
    // where that would draw a different bar, the slot tells it again, so a word lost or taken out
    // of order mends itself.
    const shown = props.shownColumns ?? SCRUB_COLUMNS
    if (surface.columns > 0 && drawnBarPx(surface.columns) !== drawnBarPx(shown)) surface.post({ columns: surface.columns })
    return <Box width={columns} height={1} />
  }
  if (columns < SCRUB_COLUMNS / 2) return <Box width={columns} height={1} /> // too short: gone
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
