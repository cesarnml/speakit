# SpeakIt

SpeakIt reads each Claude Code reply aloud the moment it finishes, and says developer terms the way developers do: kubectl, nginx, PostgreSQL, .gitignore. A small player sits above the prompt with back and ahead, play and pause, stop, a progress bar, the time and speed, and Control-Option-P plays or pauses from any app. macOS only.

Before a reply is spoken it is rewritten for listening: a code block becomes "32 lines of TypeScript", links read as their words, identifiers are split, and an open pronunciation dictionary fixes the terms speech engines get wrong. When a word still comes out wrong, tell Claude "you're pronouncing X wrong" and it saves the fix to your own dictionary.

## Try it

After installing, start a new session and ask Claude anything. For example:

1. "Explain what `kubectl rollout undo` does." The reply is read aloud when it finishes, with kubectl said as "kube control".
2. "Write a short SQLite query that counts rows per day, then explain it." The code block is read as its length and language, not symbol by symbol.
3. "You're pronouncing nginx wrong, it's engine X." Claude saves the fix, and later replies use it.

Click the SpeakIt name above the prompt to switch between reading every reply and quiet mode, where replies wait for ▶ or Control-Option-P. The list right of the player holds the session's last ten replies: pick one to hear it again.

## Voices

SpeakIt uses the first of these it finds:

- **SayIt**, a free app with natural local voices (https://sayit.sh). SpeakIt runs SayIt's command-line tool on your Mac.
- **SpeakIt Panel**, a page in your own Claude account that reads replies in Claude's voice, kept open beside your session. `/speakit panel` opens it.
- **The Mac's own voices**, through SpeakIt's helper.

## What it runs, reads and sends

- **On your Mac:** SayIt's command-line tool, when installed, and `helper/speakit-helper`, a signed and notarized Swift program built from the Swift files beside it (`helper/build.sh`). The helper speaks with the Mac's voices, listens for Control-Option-P, and reports whether the microphone is in use, so a reply waits instead of talking over dictation or a call, and one being read pauses the moment any app turns the mic on.
- **What it reads:** each finished reply of the session you're in, and, as a session opens, that session's own recent replies from its transcript, so ▶ and the reply list can play them again. Nothing else from your conversations.
- **What it writes:** its settings and log under `~/.claude/speakit/`, and your pronunciation fixes in `~/.config/speakit/dictionary.json`.
- **What leaves your Mac:** with SayIt or the Mac's voices, nothing. With SpeakIt Panel, the reply's text goes to the panel's private storage in your own Claude account (owner-only, through the Claude artifacts tools) and is deleted once it's read; Claude's voice speaks it. The panel page loads its font from Google Fonts. There is no telemetry and no other network call.
- It doesn't change Claude's permissions or settings.

## More

Full documentation, troubleshooting and the dictionary: https://github.com/cesarnml/speakit. Report a problem with the flag in the player, or `/speakit bug`. MIT license.
