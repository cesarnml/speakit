# Site

Landing page for SpeakIt: https://speakit-mod.vercel.app (Vercel project `speakit-mod`, deployed on every push to main; its root directory is `site`, so a manual `vercel deploy --prod` runs from the repo root) and https://cesarnml.github.io/speakit (GitHub Pages, deployed by `.github/workflows/pages.yml` on push).

## Re-recording the demo clips
The clips are SayIt's Kokoro model with the `am_echo` voice. Write each one with SayIt's CLI and convert it to AAC:
`sayit speak --no-play -o clip.wav --model kokoro-bf16 --voice am_echo "…"` (SayIt is sandboxed: give a bare file name, and the WAV lands in `~/Library/Containers/sh.sayit.mac.cli/Data/`), then `afconvert -f m4af -d aac -b 64000 clip.wav audio/<name>.m4a`. Write the text as SpeakIt would send it (for example "rej ex", "red").
