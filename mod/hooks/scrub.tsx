import type { ClientModule } from 'claude-code'

/** What the player hands the bar: how far along the reply is, and the colour of what is played. */
export type ScrubProps = { fraction: number; color: string }

/** The bar's width when the surface has not laid it out yet. */
export const SCRUB_COLUMNS = 16

/**
 * The player's progress bar, one continuous line: the played part in the accent colour, the rest
 * dim. A click anywhere on it posts `{ seek }`, the fraction of the reply to move to.
 */
const Scrub: ClientModule<ScrubProps> = (props, surface) => {
  const { Text } = surface.elements
  const columns = surface.columns > 0 ? surface.columns : SCRUB_COLUMNS
  surface.onPointer(e => {
    if (e.type !== 'down' || (e.button !== undefined && e.button !== 'left')) return
    const x = e.fine?.x ?? e.x + 0.5
    surface.post({ seek: Math.min(1, Math.max(0, x / columns)) })
  })
  const fraction = Number.isFinite(props.fraction) ? Math.min(1, Math.max(0, props.fraction)) : 0
  const played = Math.round(fraction * columns)
  return (
    <Text>
      <Text color={props.color}>{'━'.repeat(played)}</Text>
      <Text dimColor>{'━'.repeat(columns - played)}</Text>
    </Text>
  )
}

export default Scrub
