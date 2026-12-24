// The values SpeakIt keeps in $.state, so a write redraws whoever drew them.

/** Whether finished replies are read aloud; mirrors the global switch in $.store. */
export type AutoRead = boolean

/** Whether SayIt's CLI was found when the session started. */
export type HasSayIt = boolean

/**
 * The hint-line player while a reply this session sent to SayIt is live; null when none is.
 * Times are audio seconds at 1×, measured from the start of the reply.
 */
export type Player = { state: 'playing' | 'paused'; elapsed: number; duration: number; rate: number } | null

/**
 * The band's one-line messages, in place of toasts: one per kind, the newest drawn. `until` says
 * what clears it: `reply`, the next reply or its ×; `waiting`, the waiting reply playing or let go;
 * `sayit`, SayIt answering after a click started it.
 * Clearing one shows the one under it, if any.
 */
export type BandNote = { text: string; until: 'reply' | 'waiting' | 'sayit' }

/**
 * What the band shows of the voice: SayIt's head (`on` teal; `off` and `missing` a button that
 * starts SayIt or opens sayit.sh) and the voice that reads the next reply, or none.
 */
export type VoiceShown = { sayIt: 'on' | 'off' | 'missing'; speaker: 'SayIt' | 'Claude' | 'Mac' | null }

/**
 * The band's SpeakIt Panel button: the panel's link; '' when the artifact tools are there but no
 * panel is set up yet (the button sets one up); null when there are no artifact tools (no button).
 */
export type PanelLink = string | null

/** This session's last finished reply, for the idle bar's replay; null before the first. */
export type LastReply = string | null

/**
 * The SayIt job the player follows, kept in $.state so the mod, reloaded mid-reply, picks it up
 * again; null when none. `offset`/`charOffset` place a re-spoken job in the reply's own time.
 */
export type Following = { id: string; title?: string; rate: number; offset: number; charOffset: number; reply?: ReplyText } | null

/**
 * The whole reply as SayIt spoke it from its start: its cleaned text, and where each chunk sits in
 * the text and in the audio. Kept with `Following`, so a seek back before a re-spoken part still
 * finds its words after a reload.
 */
export type ReplyText = {
  text: string
  chunks: { textStart: number; textEnd: number; audioStart: number; audioEnd: number }[]
}

/**
 * The reading's anchor: where the reply was when the player's clock was last set, how fast it runs
 * from there, and how long the drawn bar glides to the end. Set only when the clock and SayIt part
 * ways (a start, a check that drifted, a pause, a seek, a new speed), so the band is redrawn rarely
 * and the time and bar move by themselves between. Null while nothing plays.
 */
export type Bar = {
  fraction: number
  seconds: number
  isPlaying: boolean
  seq: number
  elapsed: number // the anchor itself, in reply seconds: what the clock and the terminal bar count on from
  duration: number
  rate: number
} | null

/** A reply held while the mic was in use, waiting for ▶ or ⌃⌥P; cleared by playing or a new prompt. */
export type Waiting = boolean

/** What the idle player shows: the last reply's length, and the speed the next one plays at. */
export type Idle = { duration: number; rate: number }

/** One of the band picker's past replies: its id, its first words and its text. */
export type ReplyChoice = { value: string; label: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    'speakit': { autoRead: AutoRead; hasSayIt: HasSayIt; player: Player; lastReply: LastReply; following: Following; bar: Bar; idle: Idle; keysHelper: number | null; waiting: Waiting; barColumns: number | null; panelLink: PanelLink; bandNotes: BandNote[]; paneOpen: boolean; playerHidden: boolean; voiceShown: VoiceShown; sayItWatcher: string; paneWatcher: string; replyChoices: ReplyChoice[]; chosenReply: string | null; bandRoom: number | null }
  }
}
