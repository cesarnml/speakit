# SpeakIt Panel: Claude's voice when SayIt is missing

Date: 2026-12-16. Status: design, approved choices marked as the user's; the rest are Claude's calls.

## Intent

Without SayIt, SpeakIt reads replies with the Mac's built-in voice, which sounds robotic even with
a Premium voice installed. Claude already has a natural read-aloud voice (the speaker on a chat
reply). SpeakIt Panel lets SpeakIt use that voice when SayIt is not installed: replies are read in a
Claude voice, in a small artifact page the user keeps open beside their session.

The goal is the voice, not a new product surface. SayIt stays the best option (local, full player);
SpeakIt Panel is the natural-sounding fallback for everyone who hasn't installed it.

## What the spike proved (2026-12-16)

Throwaway spike: artifact "SpeakIt Voice" (slug `cbc0bbcd-111d-4bb8-beaa-d6c1e733936a`, source in
`notes/spike-claude-voice/index.html`) and a dev mod `cv-bridge`.

- **The voice is an official artifact capability.** `tts` (declare `capabilities: {tts: {}}`,
  `await claude.use("tts")`) speaks plain text in a Claude voice: `buttery`, `airy`, `glassy`,
  `rounded`, or the viewer's own. `speak(text | lines[])`, `add`, `pause`, `resume`, `stop`,
  `setRate(0.7–1.5)`, `onState`, `onLine`, `onPosition`. Up to 2,000 characters per line; no seek,
  no total length. It speaks only after the viewer has clicked or typed in the page.
- **It works in the artifact panel** beside a Code session in the Claude desktop app. It is
  **not** offered in an installed artifact app window (`tts` resolves `null` there, after Reload
  too), and outside viewers (other organizations) get `null`.
- **A mod can deliver text.** A mod has no DOM, `fetch`, Web Audio or `speechSynthesis` (bare JS
  sandbox; `eval` blocked), but `$.mcp.call('claude-artifacts', 'db_write', …)` works with no
  permission prompt. The panel subscribes to its `db` with `onSnapshot`.
- **Timing:** the mod's write took 1.8 s; the panel started speaking 3.2 s after the reply ended
  (≈1.8 s database + ≈1.3 s to first sound). A 1,964-character, 7-paragraph reply played whole with
  no rate limit hit.
- **Dead ends:** the installed menu-bar app (no voice); `room` relay from the installed app to the
  panel (emitted, never received); calling claude.ai's voice endpoint with the user's cookie
  (ruled out: private endpoint, user credentials).

## Goals

- When SayIt is not installed, replies are read in a Claude voice through the user's SpeakIt Panel.
- The panel shows the reply and highlights the part being spoken.
- The player in the band keeps its familiar controls, in a lean form (below).
- Low resource use: no steady network polling while idle, and very little while playing.

## Non-goals

- Replacing SayIt. SayIt stays first in line and keeps the full player.
- Highlighting inside the Claude Code transcript (a mod cannot mark up the transcript).
- The terminal, or any setup without Claude's artifact tools: there the Mac voice stays as today.
- An installed SpeakIt Panel desktop app (no voice there today).

## Anti-goals (failure even if it works)

- The robotic Mac voice playing where the Claude voice was possible.
- Anything appearing in the user's account without asking.
- A steady stream of network requests every second or two while nothing is playing.
- Replies piling up in the artifact's database.

## Decisions

The user decided:

1. **Name:** the feature and the artifact are called **SpeakIt Panel**.
2. **Lean player** with the Claude voice: play/pause, stop, speed, and skip by **paragraph**; no
   progress bar or time. The panel shows progress and highlighting. Chosen over full player parity
   to avoid a status check over the network every 2 s while playing.
3. **Reply waits for the panel.** If SayIt is missing and the panel is not open and armed, the reply
   waits ("Reply waiting", as for a busy mic) with a notification "Open SpeakIt Panel to hear it".
   Opening and arming the panel plays it. The Mac voice is kept only where SpeakIt Panel cannot
   exist (no artifact tools, e.g. the terminal).
4. **Ask before creating the panel.** The first time a reply has no voice, SpeakIt asks once:
   "SayIt isn't installed. Hear replies in a Claude voice in a SpeakIt Panel?" with **Set up**,
   **Get SayIt**, **Not now**. Set up creates the user's panel and gives its link. `/speakit panel`
   opens (or creates) it any time.

## Approaches considered

1. **SpeakIt Panel through the artifact database (chosen).** Mod writes replies and player commands
   to the user's own artifact's `db`; the panel listens and speaks with `tts`. Works today, official
   APIs only, one panel per user. Costs: the panel must be open and clicked once per load, replies
   pass through the artifact's database, no seek.
2. **One-click SayIt install** from the player (notarized 42 MB DMG from SayIt's GitHub releases).
   Fully local and the full player, but the user still installs an app. Kept as the "Get SayIt"
   answer and SayIt stays preferred.
3. **Installed menu-bar artifact app** reading a local file. Rejected: `tts` is not offered in
   installed app windows; the room relay to the panel did not deliver.

## How it works

### Voice order

`findVoice` today picks SayIt, else the Mac helper. New order:

1. **SayIt** if installed (unchanged).
2. **SpeakIt Panel** if the user's panel exists and the artifact tools are connected
   (`$.mcp.connect('claude-artifacts')` answers connected).
3. **Mac voice** only if neither can exist.

SayIt installed but not running keeps today's behaviour (its toast, then the next voice in line).

### The panel page

Shipped inside the mod (e.g. `mod/panel/index.html`) and published by the mod into the user's
account. Declares `tts` and `db` only. One screen:

- The current reply's text (SpeakIt's spoken form, so it matches what is heard), current paragraph
  highlighted; a softer mark on the estimated current sentence from `onPosition` and the paragraph's
  length (estimate; may drift).
- A **Start listening** button: the one click per page load the voice needs. After it, the panel is
  "armed" until it reloads or closes.
- Voice picker (viewer's own, buttery, airy, glassy, rounded), remembered in `localStorage`.
- A short status line (Listening / Reading / Paused) and a link back to SayIt for a local voice.

Design per the artifact design guide; SpeakIt's teal `#13A08F`, readable in light and dark.

### Data in the panel's database

All under the panel's own `db`, private to the user (owner):

- `replies/<id>`: `{ id, at, text, rate? }`, one document per reply (new documents avoid `ifVersion`
  bookkeeping). The panel speaks the newest unplayed one, deletes each reply once spoken or
  overtaken, and on arm deletes everything but the newest.
- `commands/<id>`: `{ id, at, op: 'pause'|'resume'|'stop'|'rate'|'skip', value? }`, newest wins; the
  panel deletes each after acting on it.
- `panel/presence`: `{ armedAt, seenAt, state, reply, paragraph, paragraphs }`, written by the panel
  on arm, on each state change, and every 60 s while armed. Every write of it needs the version it
  last got back (`ifVersion`); the page keeps it.

### Mod side

A third voice, next to SayIt and the helper, written in TypeScript over `$.mcp.call` instead of a
process. It answers the commands the player already uses, in lean form:

- **speak:** clean the text as today (dictionary, speech rules), then read `panel/presence`. Armed
  and seen in the last 90 s: write `replies/<id>`. Otherwise: hold the reply ("Reply waiting",
  notification "Open SpeakIt Panel to hear it") and still write it, so arming the panel plays it.
- **pause / resume / stop / speed / skip paragraph:** write a `commands/<id>` document.
- **status:** no polling loop. The player runs on its own estimate (characters ÷ chars-per-second at
  the chosen rate) and reads `panel/presence` once near the estimated end and once after each
  command, to learn the real state (ended, paused, which paragraph).
- **New prompt** stops the reply (existing behaviour) by writing `stop`.
- **Speeds:** the voice accepts 0.7–1.5, so the speed button cycles 1×, 1.25×, 1.5× with the panel
  (SayIt keeps 1×, 1.5×, 2×).

### Setup and updates

- First reply with no voice → the ask in decision 4 (shown once per session, at most once a day,
  "Not now" respected the same way as today's SayIt offer, a `Don't ask again` too).
- **Set up:** publish the page (`publish_version` with title "SpeakIt Panel", icon), then
  `declare_capabilities` `{tts: {}, db: {}}`. Keep the slug and the page version SpeakIt shipped in
  `$.store` (shared across sessions). Show the link and say: open it beside the session, press
  Start listening.
- **Updates:** when the shipped page version differs from the stored one, republish (read the live
  version with `get_artifact` first, then `publish_version` with `base_version`).
- If the stored artifact is gone (deleted), forget the slug and ask again next time.

### What the user sees

- Band player with the Claude voice: ◀¶ ⏸/▶ ■ ¶▶ and the speed; no bar or time.
- "Reply waiting" when the panel isn't armed, with the notification; ▶ or ⌃⌥P then shows a toast
  with the panel's link instead of playing.
- The panel beside the session: the reply, highlighted as it is read.

### Settled after the builder check (Claude's calls)

- **The mod has no push path; polling is bounded.** While "Reply waiting" shows, the mod reads
  `panel/presence` every 5 s for at most 10 minutes. When it reads as armed, the waiting label and
  notification clear, and the band shows the reply as playing. After 10 minutes it stops looking,
  and the next prompt or ▶ looks again. While a reply plays, the reads stay as above: one near the
  estimated end and one after each command. Nothing is read while idle.
- **A closing panel says so, and every reply is checked.** On `pagehide` the panel writes
  `state: 'closed'` to `panel/presence` (best effort). Separately, the panel deletes a reply's
  document when it starts speaking it. About 6 s after writing a reply, the mod reads that document
  back. If it is still there, the panel did not pick it up: the mod holds it as "Reply waiting". This
  catches a panel closed less than 90 s ago.
- **The database is owner-only by rule.** Declare
  `db: {rules: [{path: "replies", read: "owner", write: "owner"}, {path: "commands", read: "owner", write: "owner"}, {path: "panel", read: "owner", write: "owner"}]}`.
  The reply text then stays readable only by the user, even if they later share the page.
- **One panel per user, found by title.** Before offering Set up, and when the stored slug is
  missing or gone, the mod calls `list_artifacts` with `query: "SpeakIt Panel"` and adopts the
  user's own match. `$.store` is per machine, so a second Mac finds the first one's panel instead of
  making another.
- **The first build step proves the setup calls from a mod.** Before anything else is built, a test
  mod calls `publish_version` with the full page, then `declare_capabilities`, `get_artifact` and
  `list_artifacts`, all through `$.mcp.call`. That shows whether they run without a prompt and
  whether the page's size is accepted. The order is publish first, then declare, as the artifacts
  server requires for a new page. If any call is refused, Set up falls back to Claude publishing the
  page in the session, and the plan changes there.

## Constraints and risks

- Desktop app only, and only where the `claude-artifacts` tools are connected; the builder must
  check how the server is named and whether it is present in terminal sessions.
- One click per panel load; the panel may reload on a new page version.
- Unknown rate limits on long or frequent readings; `rate_limited` from `speak()` should show in the
  panel and the band ("Claude's voice is busy; try again shortly").
- Replies live briefly in the artifact database (Anthropic's servers) until spoken; the panel
  deletes them. Mention this in the README and in the setup ask.
- Concurrent sessions: only the on-screen session reads by itself (existing rule), so one panel
  serves all sessions.

## Left to the builder

- Exact module layout (a `panel.ts` voice beside `sayit.ts`, and how `findVoice`/`useVoice` route to
  a non-process voice).
- Chars-per-second constant for the estimate (start from the helper's `CHARS_PER_SECOND`).
- Panel visual details within the guide.
- Tests: the mod side with a fake `$.mcp`; the paragraph splitting and presence freshness as pure
  functions.
- Removing the spike: the `cv-bridge` dev mod and, once SpeakIt Panel works, the spike artifact.

## Addendum (2026-12-16, after the in-app run): one panel for every voice

Decided with the user, one question at a time:

1. **Fold the read-along into this release.** SpeakIt is the band plus the panel. With SayIt the panel follows along: it shows the reply and highlights the sentence SayIt is saying. Without SayIt it is Claude's voice, as above. The Mac voice is only for people without a panel (they said no, or the terminal, which has no artifact tools).
2. **No clicks in the panel for now.** Jumping by clicking a paragraph needs the mod to poll the panel on a timer. Deferred. The band's previous/next paragraph buttons, and a click on the bar (to the paragraph at that point), are the stopgap.
3. **SayIt users are asked once**: "Read replies along in a SpeakIt Panel? SayIt keeps reading them aloud." (`Set up`, `Not now`, `Don’t ask again`), with the same cadence as the other ask and its own store key.
4. **No SayIt, panel closed: the reply keeps waiting.** No Mac voice in between.

Also from the run: the bar and the time come back with the Claude voice (estimated), and the panel keeps the paragraph being read in view.

**How the read-along works.** The mod writes one small document to the panel's `reading` collection whenever the band re-anchors: a start, pause, resume, seek, speed change, a longer reply as SayIt makes more of it, or a stop. Nothing is written in steady play. The document says where the reply is (`elapsed` reply seconds at clock time `at`, `rate`, `state`). The first one for a reply also carries SayIt's cleaned text and its sentence timings (`chunks`). The panel counts on by its own clock and highlights the sentence whose audio span holds the position, and the paragraph around it. It doesn't speak and needs no Start listening. It keeps the newest reply's documents and deletes older ones. `reading` is owner-only like the others.
