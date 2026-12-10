# Landing page teardown — 2026-12-10

The user's review of speakit-mod.vercel.app, section by section, plus two SpeakIt bugs/ideas that came up. Nothing here is built yet. Read this before reworking the site.

## The big idea (from item 7)
For a year developers have been told to stop typing prompts and talk to their agent: a spoken brain dump carries nuance that typing filters out. SpeakIt closes the loop: **you talk to your agent, and your agent talks back.** Working with Claude starts to feel like working with a colleague, like the Star Trek computer. The page should put that picture in people's heads. This framing should drive the hero, the intro and the demo.

## Section by section
1. *(SpeakIt, not the site; see Product below)*
2. **Hero headline:** "Claude Code reads its replies to you" doesn't sell, and Claude Code can already read replies aloud. Needs a catchier headline and a generated hero image right at the top.
3. **Hero intro paragraph:** accurate, way too wordy.
4. **Hero demo (animated chat):** keep the animation. The question and reply are dull. Like sayit.sh's "The lost art of being read to" essay, the text being read should be the pitch itself, with common dev terms worked in.
5. **Why it exists:** keep. The first section that lands: the real reason it exists (tired eyes, hunting the hover-only speaker), plus the guy-with-the-cat image. Best raw material for the new hero.
6. **Hear the difference:** keep the section, swap the examples. kubectl, nginx, PostgreSQL are too niche or ops-flavored. Use terms every developer knows. Keep plugins, chmod, ⌃⌥P.
7. **From reply to speech:** too wordy, too much about internals, not catchy. Replace it with the big idea above.
8. **A player above the prompt:** the screenshot feels cut off from Claude Code. Show more of the Claude desktop app and highlight what SpeakIt adds. Keep "it cooks" in the prompt box. The third bullet uses the 〰 squiggle instead of the real logo. Bullets are flat; better angle: each reply becomes a little podcast.
9. **When a word comes out wrong + Teaching it words:** comes out of nowhere and is too geeky. Merge them into one "make it better" section: the lazy way (just tell Claude) and the literal way (`/speakit say X Y`, which saves the fix with a short confirmation that isn't read aloud). Keep one short example. Move the file path and the command list to a docs page. Use universal dev terms.
10. **Auto-read on/off:** out of Tips and into its own section. Two equally valid ways to use SpeakIt: auto-read, and **quiet mode** (not "off"), where ⌃⌥P or ▶ plays the latest reply. That's the shortcut Claude Code never gave its speaker.
11. **Mac voice setup:** this decides the first impression. Out of the box, the robotic voice turns people off, and Claude's own speaker sounds better. Show the four steps as **pictures** (a slideshow of real System Settings windows, current macOS), not text.
13. **Report tip:** good, but "Report a quirk in two clicks" is internal-sounding and inaccurate (click, Enter, then approve). Retitle around the intent: "Help make it better." Test the ⚑ end to end before the page describes it.
14. **Share your fixes:** good community spirit, too wordy. One line plus the copy box. Could pair with 13 as "make it better together".
15. **Voices:** too factual and too late. Say plainly that SayIt is the best experience and the Mac voice is an underwhelming fallback even with Premium. Order: Get SayIt first, then "No SayIt?" with the slideshow from 11.
16. **Install:** fine but repeats the hero. Once the hero has a single CTA button pointing here, this is the one complete install spot.
17. **Footer:** fine. Add a link to a new **docs/reference page** (same theme, linked both ways) for the internals: dictionary file, all `/speakit` commands, logs, how it works.

## Product (SpeakIt code, separate from the site)
1. **Quitting Claude Code doesn't stop a reply that's being read.** It should stop.
12. **Investigate Claude's own read-aloud voice:** find what Claude Code's built-in speaker uses on a fresh Mac, and whether SpeakIt's fallback can use it, so out of the box it sounds at least as good as Claude's own.

## Proposed page order
1. Hero: new headline (agent talks back), one short line, one "Get SpeakIt" button, hero image, demo where the reply is the pitch
2. Why it exists (kept)
3. Two ways to listen: auto-read and quiet mode (⌃⌥P)
4. Hear the difference (universal terms)
5. Every reply, a little podcast (player shown inside Claude desktop)
6. Make it sound good: SayIt first, then the Premium-voice slideshow
7. Make it better together: tell Claude or `/speakit say`, report a problem, share your fixes
8. Install
9. Footer, with a Docs link; plus a separate docs page
