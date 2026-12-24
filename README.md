<div align="center">

<img src="site/img/hero-1.jpg" alt="A developer leaning back in a chair while SpeakIt reads Claude Code aloud" width="100%">

# Stop reading Claude. Listen with SpeakIt.

**SpeakIt reads every Claude Code reply aloud the moment it finishes,<br>with developer terms said the way developers say them.**

<br>

[![Website](https://img.shields.io/badge/Hear_it-speakit--mod.vercel.app-13A08F?style=for-the-badge)](https://speakit-mod.vercel.app)
[![Install](https://img.shields.io/badge/Install-2_commands-14181A?style=for-the-badge)](#install)

![macOS](https://img.shields.io/badge/macOS-14181A?logo=apple&logoColor=white)
![Claude Code](https://img.shields.io/badge/Claude_Code-mod-13A08F)
![License](https://img.shields.io/github/license/cesarnml/speakit?color=13A08F)
![Stars](https://img.shields.io/github/stars/cesarnml/speakit?style=flat&color=13A08F)
![Status](https://img.shields.io/badge/status-preview-lightgrey)
[![Listed on ClaudeMod](https://img.shields.io/badge/Listed%20on-ClaudeMod-10b981?style=flat-square)](https://www.claudemod.com/mods/speakit)

</div>

<br>

<p align="center">
  <img src="brand/social/linkedin-player.png" alt="The SpeakIt player above the Claude Code prompt: play, pause, skip 10 seconds, progress bar, speed" width="860">
</p>

## New in 0.2.0: SpeakIt Panel

A small page that opens beside your session in the Claude desktop app and shows the reply as it's read, the current sentence highlighted. Have SayIt? The panel reads along with it. No SayIt? The panel is the voice, using Claude's own. Open it with the ▤ button on the player, or type `/speakit panel`.

<p align="center">
  <a href="brand/social/speakit-panel.mp4"><img src="brand/readme/panel-poster.png" alt="Watch the 31-second silent tour of SpeakIt Panel" width="860"></a>
</p>

<p align="center">
  <img src="brand/readme/panel-dark.png" alt="SpeakIt Panel in dark mode, reading a reply in Claude's voice with the current sentence highlighted" width="420">
</p>

## Watch it (sound on)

<p align="center">
  <a href="https://www.youtube.com/watch?v=TgD_N07mnMo"><img src="brand/readme/demo-poster.png" alt="Play the 43-second SpeakIt demo on YouTube: a Claude Code reply read aloud, developer terms said right, and the player's controls" width="860"></a>
</p>

## Your agent talks back

Every sci-fi ship had a computer that answered out loud while your hands stayed on the controls. Dictate a prompt, let Claude work, then hear the report. SpeakIt closes the loop.

<p align="center">
  <img src="brand/readme/flow.svg" alt="Claude Code to the SpeakIt mod to SayIt to your ears" width="860">
</p>

## Code, said like a developer

Generic text-to-speech trips over everything you type all day. SpeakIt cleans the reply first: markdown becomes speech, code blocks become "32 lines of Java", `camelCase` splits into words, and a dictionary fixes the terms.

<p align="center">
  <img src="brand/readme/said.svg" alt="kubectl, nginx, PostgreSQL, .gitignore, SQLite and stderr, and how SpeakIt says each one" width="860">
</p>

<p align="center"><b><a href="https://speakit-mod.vercel.app">▶ Hear the difference on the site</a></b></p>

## Two ways to listen

<p align="center">
  <img src="site/img/modes.jpg" alt="Left: lean back while replies play. Right: replies wait behind a play button" width="760">
</p>

| 🎧 **Auto-read** | 🔇 **Quiet mode** |
| --- | --- |
| Every reply plays the moment it finishes. Send a new prompt and it stops. | Replies wait behind ▶. Press <kbd>⌃</kbd><kbd>⌥</kbd><kbd>P</kbd> when you want the latest one. |

Click the `〰 SpeakIt` chip to switch, or type `/speakit auto` or `/speakit quiet` (which also stops the voice right away). It applies to all your sessions. `/speakit` hides the player in the session you're in, or brings it back (`/speakit show` and `/speakit hide` do just the one); replies are still read aloud while it's hidden. The player has back and ahead 10 seconds, play and pause, stop, a clickable progress bar, the time, and speed. With Claude's voice the skip buttons move by paragraph, the bar jumps to the paragraph you click, and speed goes 1×, 1.25×, 1.5×. The ▤ button opens your SpeakIt Panel (or sets one up). A list right of the player holds the session's last ten replies: pick one to hear it again. After a restart, ▶ and <kbd>⌃⌥P</kbd> play the session's last reply. In a narrow window the band drops its extras first and always keeps the play controls.

## It sounds good

<p align="center">
  <img src="site/img/sound.jpg" alt="Left: a rusty robot voice. Right: a warm natural voice" width="760">
</p>

The voice is half the experience.

- **Best: [SayIt](https://sayit.sh/).** Natural voices that run locally on your Mac. Free, open source, no cloud. Install it and SpeakIt uses it on its own. Keep its recommended model, **Phonon 31M English** (SayIt › Voices › Model): it reads cleanly from the first word.
- **SpeakIt Panel, beside your session.** In the Claude desktop app, SpeakIt offers to set up a SpeakIt Panel once: a small page in your own account, private to you, easier to read than the chat. Click **Set up**, or the ▤ button on the player, or type `/speakit panel`: it opens in the side pane beside your session.
  - **With SayIt**, the panel reads along: it shows each reply and highlights the sentence SayIt is saying.
  - **Without SayIt**, the panel is the voice: press **Start listening** and replies are read in Claude's voice, the paragraph highlighted. Click a paragraph to hear it from there. If the panel is open in more than one window, only the one where you last pressed **Start listening** speaks. Each reply passes briefly through the panel's private storage and is deleted once it's read. If the panel is closed when a reply lands, the band says *Reply waiting* and the reply plays as soon as you open the panel.
- **No SayIt and no panel? Mac voices.** This is also the voice in the terminal, which has no panel. Replies are read with the best voice installed, with the same player. A fresh Mac only has robotic ones, so download a Premium voice: System Settings › Accessibility › Read & Speak, click ⓘ on the System voice row, then Voice, and get Zoe (Premium) or Ava (Premium). SpeakIt picks it up on its own.

## Teach it, and pass it on

<p align="center">
  <img src="site/img/together.jpg" alt="Developers around the world adding pronunciations to one shared dictionary" width="760">
</p>

Every developer says a few words SpeakIt hasn't met yet.

| | |
| --- | --- |
| **Fix a word** | `/speakit say nginx N gin X`, or tell Claude "you're pronouncing X wrong" and it adds the fix. Yours always win, and stay on your Mac. `/speakit words` lists them. |
| **Report a quirk** | Click the faint ⚑ on the player, or type `/speakit bug`. Claude drafts the GitHub issue and shows it to you before posting. Logs in `~/.claude/speakit/` record replies only as a fingerprint and length. |
| **Share your fixes** | Add a term to [`mod/dictionary/base.json`](mod/dictionary/base.json) or a language pack, then open a PR. See the [dictionary guide](mod/dictionary/README.md). |

## Install

Preview. Works in the Claude desktop app and the terminal on macOS. The helper behind the shortcut and the Mac-voice fallback is signed and notarized.

```text
/plugin marketplace add cesarnml/speakit
/plugin install speakit@speakit
```

Or paste this into Claude Code and let it do the work:

```text
Install the SpeakIt plugin for me: run claude plugin marketplace add cesarnml/speakit, then claude plugin install speakit@speakit. When both succeed, tell me to start a new session.
```

In the desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `cesarnml/speakit`, then **Add plugin**. Start a new session and the player appears with the first reply.

## Under the hood

| Folder | What's in it |
| --- | --- |
| [`mod/`](mod) | The Claude Code mod: hooks, tests, types |
| [`mod/dictionary/`](mod/dictionary) | The pronunciation dictionary: `base.json` plus language packs |
| [`mod/helper/`](mod/helper) | `speakit-helper`, in Swift: the ⌃⌥P key and the Mac-voice fallback |
| [`brand/`](brand) | The mark, icon and wordmark |
| [`site/`](site) | The landing page |

**Coming:** session rules (unread markers, split view) and a listing in Claude's plugin directory.

---

<div align="center">

<img src="brand/logo.svg" width="40" alt="SpeakIt"><br>
MIT licensed. Speech by <a href="https://sayit.sh/">SayIt</a>. Made for people who'd rather listen.

</div>
