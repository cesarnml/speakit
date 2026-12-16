import { Audio } from "@remotion/media";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { Sequence, staticFile } from "remotion";
import { SAMPLE } from "./PanelPage";
import { DESK_READ_START, Scenes, type Timeline } from "./PanelVideo";
import secs from "./panel-audio.json";

// SpeakIt Panel with sound, for dev.to and YouTube: the tour, with the reply read by SayIt
// (Phonon "Russell", one clip per sentence so the panel marks the sentence being said) and a
// narrator (Phonon "Harper"). Clips: scripts/record-panel.sh, then scripts/panel-audio.sh.
const FPS = 30;
const T = 12;
const S = secs as Record<string, number>;
const fr = (s: number) => Math.ceil(s * FPS);

const timeline: Timeline = (() => {
  const out: Timeline = [];
  let at = DESK_READ_START;
  let k = 0;
  SAMPLE.forEach((para, i) => {
    if (i > 0) at += fr(0.35); // a breath between paragraphs
    para.forEach((_, j) => {
      const clip = `s${k++}`;
      const len = fr(S[clip]);
      out.push({ para: i, sentence: j, clip, from: at, len });
      at += len + fr(0.12);
    });
  });
  return out;
})();

const last = timeline[timeline.length - 1];
export const SOUND_SCENES = {
  intro: Math.max(80, fr(S.intro) + 30),
  desk: last.from + last.len + 40,
  modes: Math.max(200, fr(S.modes) + 50),
  outro: Math.max(130, fr(S.outro) + 60),
};
export const SOUND_LEN = Object.values(SOUND_SCENES).reduce((a, b) => a + b, 0) - T * 3;

const xf = <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: T })} />;

const Narrate: React.FC<{ clip: string; from: number }> = ({ clip, from }) => (
  <Sequence name={`Narrator: ${clip}`} from={from} durationInFrames={fr(S[clip]) + 2}>
    <Audio src={staticFile(`audio/panel/${clip}.m4a`)} />
  </Sequence>
);

export const PanelSound = () => (
  <TransitionSeries>
    <TransitionSeries.Sequence name="Intro" durationInFrames={SOUND_SCENES.intro}>
      <Scenes.Intro />
      <Narrate clip="intro" from={12} />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Desk" durationInFrames={SOUND_SCENES.desk}>
      <Scenes.Desk timeline={timeline} />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Modes" durationInFrames={SOUND_SCENES.modes}>
      <Scenes.Modes />
      <Narrate clip="modes" from={14} />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Outro" durationInFrames={SOUND_SCENES.outro}>
      <Scenes.Outro />
      <Narrate clip="outro" from={14} />
    </TransitionSeries.Sequence>
  </TransitionSeries>
);
