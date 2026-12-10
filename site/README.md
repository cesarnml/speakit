# Site

Landing page for SpeakIt: https://speakit-mod.vercel.app (Vercel project `speakit-mod`, deployed on every push to main; its root directory is `site`, so a manual `vercel deploy --prod` runs from the repo root) and https://cesarnml.github.io/speakit (GitHub Pages, deployed by `.github/workflows/pages.yml` on push).

## Re-recording the demo clips
The clips are SayIt's Phonon 31M English model (its recommended default) with the `Russell` voice. Write each one with SayIt's CLI and convert it to AAC:
`sayit speak --no-play -o clip.wav --model phonon-31m-en --voice Russell "…"` (SayIt is sandboxed: give a bare file name, and the WAV lands in `~/Library/Containers/sh.sayit.mac.cli/Data/`), then `afconvert -f m4af -d aac -b 64000 clip.wav audio/<name>.m4a`. Write the text as SpeakIt would send it (for example "rej ex", "red").
