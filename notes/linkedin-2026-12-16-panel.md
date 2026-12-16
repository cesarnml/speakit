# LinkedIn post: SpeakIt 0.2, SpeakIt Panel (2026-12-16)

Attach: `brand/social/speakit-panel.mp4` (31 s, silent, 16:9).

---

Earlier this month I got tired of hovering over every Claude Code reply to find the little speaker icon. So I built SpeakIt, a mod that reads each reply out loud the moment it's done. And it says kubectl, stderr and SQLite the way developers do.

Then I noticed I wanted the words on screen too, especially in long replies.

So 0.2 adds SpeakIt Panel. It's a small page that opens next to your session in the Claude desktop app. The reply shows up there as plain, readable text, and the sentence being spoken is highlighted as it goes.

If you use SayIt (free, local voices on your Mac), the panel just follows along. If you don't, the panel does the reading itself, in Claude's own voice. Press Start listening once and every reply after that plays on its own.

Now I lean back, listen, and glance over when a file name or a number goes by.

It's free and open source, for Claude Code on macOS. Type /speakit panel to try it.

Site: https://speakit-mod.vercel.app
Code: https://github.com/cesarnml/speakit

If it mispronounces a word you say every day, tell me and I'll add it to the dictionary.
