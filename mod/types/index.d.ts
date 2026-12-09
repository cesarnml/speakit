// The values Make It Known keeps in $.state, so a write redraws whoever drew them.

/** Whether finished replies are read aloud; mirrors the global switch in $.store. */
export type AutoRead = boolean

/** Whether SayIt's CLI was found when the session started. */
export type HasSayIt = boolean

/**
 * The hint-line player while a reply this session sent to SayIt is live; null when none is.
 * Times are audio seconds at 1×, measured from the start of the reply.
 */
export type Player = { state: 'playing' | 'paused'; elapsed: number; duration: number; rate: number } | null

declare module 'claude-code' {
  interface PluginState {
    'make-it-known': { autoRead: AutoRead; hasSayIt: HasSayIt; player: Player }
  }
}
