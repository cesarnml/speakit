import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { Controls } from "./scenes/Controls";
import { End } from "./scenes/End";
import { Hunt } from "./scenes/Hunt";
import { Reply } from "./scenes/Reply";
import { Said } from "./scenes/Said";
import { Title } from "./scenes/Title";

export const T = 10; // crossfade frames
export const SCENES = { title: 90, hunt: 130, reply: 470, said: 330, controls: 190, end: 130 };
export const DEMO_LEN = Object.values(SCENES).reduce((a, b) => a + b, 0) - T * 5;

const xf = <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: T })} />;

export const Demo = () => (
  <TransitionSeries>
    <TransitionSeries.Sequence name="Title" durationInFrames={90}>
      <Title />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Hunt" durationInFrames={130}>
      <Hunt />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Reply" durationInFrames={470}>
      <Reply />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Said" durationInFrames={330}>
      <Said />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="Controls" durationInFrames={190}>
      <Controls />
    </TransitionSeries.Sequence>
    {xf}
    <TransitionSeries.Sequence name="End" durationInFrames={130}>
      <End />
    </TransitionSeries.Sequence>
  </TransitionSeries>
);
