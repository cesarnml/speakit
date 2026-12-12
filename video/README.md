# SpeakIt demo video

The 43-second demo in `brand/social/speakit-demo.mp4`, made with [Remotion](https://www.remotion.dev). The audio is real SpeakIt output: the SayIt (Phonon) clips from `site/audio/`, copied into `public/audio/`.

```bash
npm i
npx remotion studio                                   # preview and edit
npx remotion render Demo out/speakit-demo.mp4 --crf=18 # then copy to brand/social/
npx remotion still Poster ../brand/readme/demo-poster.png --scale=0.5
```

Scenes are in `src/scenes/`, one file each; `src/Demo.tsx` sets their order and length.
