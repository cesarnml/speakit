// The values Make It Known keeps in $.state, so a write redraws whoever drew them.

/** Whether finished replies are read aloud; mirrors the global switch in $.store. */
export type AutoRead = boolean

/** Whether SayIt's CLI was found when the session started. */
export type HasSayIt = boolean

/** Whether a reply this session sent to SayIt is playing now (not paused), to animate the chip. */
export type Speaking = boolean

declare module 'claude-code' {
  interface PluginState {
    'make-it-known': { autoRead: AutoRead; hasSayIt: HasSayIt; speaking: Speaking }
  }
}
