# SpeakIt Panel (0.2.0): decisions and deferred issues

Written at the end of the `speakit-panel` branch, from its working ledger. "Yours" marks a decision you made; the rest are calls made while building, each with what it costs if it was wrong.

## Decisions you made

- Version 0.2.0, since this is a big feature.
- The panel carries SpeakIt's bubble and wordmark, with a calmer highlight: the current paragraph in full ink with a teal rule, the others dimmed, and one tint on the sentence being read.
- No voice picker: the panel uses the voice chosen in Claude.
- The panel exists with every voice: with SayIt, the panel reads along.
- SayIt users are asked once whether they want the panel.
- With SayIt not installed and the panel closed, a reply waits for the panel.
- The panel always opens in the desktop's side pane, never a browser.
- Only one open panel speaks: the window where Start listening was pressed last.
- The panel shows the reply as written (markdown cleaned), not SayIt's respellings.
- With SayIt quit mid-session, Claude's voice in the panel stands in before the Mac voice.
- No toasts: messages show as one short line on the band (40 characters or fewer), each with a ×.
- ▤ toggles the side pane, teal while it's open.
- The band row: speed, SayIt's own icon (teal when on; a click starts SayIt or opens sayit.sh), ▤, a speaker with the voice name, then ⚑.
- SpeakIt checks every 10 seconds whether SayIt is running, and the band says "Starting SayIt…" while it starts.

## Calls made while building

- Replies go to the panel as lines of at most 1,800 characters, split by SpeakIt, so the page stays simple. If wrong: trivial.
- The panel's storage is readable and writable only by you. If wrong: none.
- A reply older than 10 minutes when you press Start listening is dropped unread. If wrong: a reply that waited over 10 minutes must be asked again.
- The panel deletes a reply only once speech starts. A panel closed before that keeps the reply, and plays it when reopened.
- A reply counts as "picked up" only when speech starts. SpeakIt checks for that every 5 seconds.
- A very short reply keeps the player up at least 6 seconds, until the pickup check confirms it.
- If Claude's voice is rate-limited, SpeakIt says so and takes the reply back; you replay it with ▶.
- At each session start SpeakIt looks up your panel: one lookup per session. A deleted panel is forgotten, and with two named "SpeakIt Panel" the newest is adopted.
- An adopted panel is republished once, so it runs the current page.
- ▲/▼ skips in the panel jump by paragraph (a track-skip icon), not by 10 seconds.
- Pause and speed change on the band at once, and roll back if the command fails.
- With SayIt, the panel's read-along position is written only when it drifts by more than 1 second. If wrong: a drift under 1 second goes uncorrected until the next change.
- The page tidies its own read-along records; with the panel never opened, a few small records pile up until it is.
- While Claude's voice reads in the panel, SayIt read-along records are ignored.
- Within one SayIt audio chunk, the highlighted sentence is estimated by its share of the chunk.
- The Artifacts pane lists what this session published, so in a later session with an up-to-date page, ▤ might open a pane without the panel. You confirmed it shows today. Worth checking after release.
- A click anywhere on the band can't clear messages: a hook for that delayed the other buttons. Only a message's own × clears it.
- The ▤ colour and the SayIt head can lag reality: the pane by up to one reply, SayIt by up to 10 seconds.
- SayIt's icon is its 38-pixel menu-bar image, so it would blur if drawn much larger.

## Deferred issues (small, not fixed)

- If the artifact service flaps right after a reply is written, the reply can read as "not listening" instead of an error.
- If the service flaps after a prompt, an old reply can stay for a panel opened within 10 minutes.
- A Claude-voice reply in the panel can be replaced by old SayIt read-along records (only when one panel has seen both voices).
- A seek under 1 second while paused isn't sent to the panel.
- A reply mid-read is lost when the voice moves to another window.
- Two replies with the same first 80 characters and paragraph count can swap their written text.
- A long paragraph can put the Claude-voice highlight one line early or late.
- A panel window loaded before an update keeps the old page until reloaded.
- A prompt arriving just as a reply starts waiting can leave "Press Start listening in the panel" until its ×.
- ▤ turns grey even if closing the pane failed, until the next reply.
- Closing via ▤ closes the whole Artifacts pane, including other artifacts open there.
- One-off messages clear when a reply starts reading, so with auto-read off they stay until their ×.
- A second click on the head during a slow SayIt start runs a second 15-second wait.
- The pane check saves its state each reply even when unchanged.
- SayIt installed mid-session isn't noticed until the next session.
