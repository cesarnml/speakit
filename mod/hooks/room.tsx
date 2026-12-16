import type { ClientModule } from 'claude-code'

/** What the band last heard of its width, so the region speaks only when that changes. */
export type RoomProps = { known: number | null }

/**
 * An empty region as wide as the band: it says how many cells the band has (`{ room }`), once per
 * change, so the band can leave out its least needed pieces when it is short of room. It draws
 * nothing and takes no clicks.
 */
const Room: ClientModule<RoomProps, undefined> = (props, surface) => {
  const { Box } = surface.elements
  if (surface.columns > 0 && surface.columns !== props.known) surface.post({ room: surface.columns })
  return <Box width="100%" height={1} />
}

export default Room
