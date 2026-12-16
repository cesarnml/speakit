# dev.to post: SpeakIt Panel (0.2)

- Cover: `brand/social/devto-panel-cover.png` (1000×420)
- Video: `brand/social/speakit-panel-sound.mp4` (67 s, with sound). Upload it to YouTube (unlisted is fine), then replace `VIDEO_ID` below. dev.to only embeds hosted video ({% embed %} with a YouTube/Vimeo link); it won't play an uploaded mp4 in the body.
- Tags (max 4): `claude`, `ai`, `opensource`, `productivity` (same as the first post)
- Title: **SpeakIt Panel: hear Claude Code's replies in Claude's own voice**
  - Alternatives: "Follow along: SpeakIt now highlights the sentence Claude is saying" / "SpeakIt 0.2: a read-along panel for Claude Code"

---

Last week I posted [Stop reading Claude. Listen instead.](https://dev.to/cesarnml/stop-reading-claude-listen-instead-39i1) about SpeakIt, a free Claude Code mod that reads every reply out loud the moment it finishes.

One gap bugged me: if you didn't have [SayIt](https://github.com/callebtc/sayit) installed, SpeakIt fell back to the Mac's built-in voice. Even the Premium Mac voices are a poor substitute for Claude's own voice, and nowhere near SayIt.

SpeakIt 0.2 fixes that with **SpeakIt Panel**.

{% embed https://www.youtube.com/watch?v=MW-eTx992wo %}

*Sound on. The reply in this video is read by SayIt, so you can see the panel following along. Without SayIt, the panel itself does the reading in Claude's voice.*

## What it is

A small page that opens beside your session in the Claude desktop app. When Claude finishes a reply, the panel shows it and highlights the sentence being read right now.

- **No SayIt?** The panel is the voice. It reads in Claude's own voice, the one from the Claude apps.
- **Have SayIt?** SayIt keeps speaking, and the panel reads along, marking each sentence as it's said.
- **Neither works?** The Mac voice is still there, but it's now the last resort.

Yes, the text is already in the chat. But seeing exactly which line is being spoken is surprisingly useful. Glance over, find your place, keep listening.

## How to turn it on

You need the Claude desktop app (Code tab) and SpeakIt 0.2 or later.

1. Click the **▤** button on the SpeakIt player above the prompt, or type `/speakit panel`.
2. The panel opens beside your session. Press **Start listening** once. Browsers only let a page speak after a click, so this is a one-time nudge each time the panel opens.
3. Send a prompt. When Claude's done, the reply reads itself.

The player stays in charge: pause, skip by paragraph, click the bar to jump, and set speed to 1×, 1.25× or 1.5×. <kbd>⌃⌥P</kbd> works from any app while a reply plays.

## A few details I'm happy with

- **The panel shows what Claude wrote; the voice hears what it should say.** SpeakIt still rewrites replies for listening (code blocks become "32 lines of TypeScript", `stdout` becomes "standard out"), but the panel displays the original text, so the highlight lines up with what you see in the chat.
- **Close the panel and nothing is lost.** If a reply arrives while the panel is closed, the player says "Reply waiting" and you get a notification. Reopen the panel and it plays, no click needed.
- **Nothing to install for the voice.** Claude's voice comes from the Claude desktop app itself. No API key, no extra model download.

## Try it

SpeakIt is free and MIT-licensed. It runs on macOS with Claude Code.

👉 **[speakit-mod.vercel.app](https://speakit-mod.vercel.app)** · [GitHub](https://github.com/cesarnml/speakit)

Already on SpeakIt? Update the mod and click ▤.

If you try it, I'd love to hear which voice you end up keeping, and which developer terms it still mispronounces. The pronunciation dictionary is open, and PRs are welcome.
