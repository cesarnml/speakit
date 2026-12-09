import type { ClientModule } from 'claude-code'

/** What the player hands the bar: how far along the reply is, and the colour of what is played. */
export type ScrubProps = { fraction: number; color: string; isDrawn?: boolean }

/** The bar's width when the surface has not laid it out yet. */
export const SCRUB_COLUMNS = 16

/** The unplayed part's fill: a quiet grey that reads on light and dark. */
const TRACK = '#8A8F9855'

/**
 * The player's progress bar: one solid bar of filled cells, the played part in the accent colour,
 * the rest a quiet track. Cells, not line glyphs, so it keeps its width and never wraps. A click
 * anywhere on it posts `{ seek }`, the fraction of the reply to move to.
 */
const Scrub: ClientModule<ScrubProps> = (props, surface) => {
  const { Box } = surface.elements
  const columns = surface.columns > 0 ? surface.columns : SCRUB_COLUMNS
  surface.onPointer(e => {
    if (e.type !== 'down' || (e.button !== undefined && e.button !== 'left')) return
    const x = e.fine?.x ?? e.x + 0.5
    surface.post({ seek: Math.min(1, Math.max(0, x / columns)) })
  })
  const fraction = Number.isFinite(props.fraction) ? Math.min(1, Math.max(0, props.fraction)) : 0
  const played = Math.round(fraction * columns)
  // Off the terminal an Svg beneath draws the bar and this only takes the clicks.
  if (props.isDrawn === false) return <Box width={columns} height={1} />
  return (
    <Box mono flexDirection="row" width={columns} height={1}>
      {played > 0 && <Box width={played} height={1} backgroundColor={props.color} />}
      {played < columns && <Box width={columns - played} height={1} backgroundColor={TRACK} />}
    </Box>
  )
}

export default Scrub
