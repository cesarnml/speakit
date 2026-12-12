import { Composition, Folder } from "remotion";
import { Demo, DEMO_LEN, SCENES } from "./Demo";
import { Poster } from "./Poster";
import { Controls } from "./scenes/Controls";
import { End } from "./scenes/End";
import { Hunt } from "./scenes/Hunt";
import { Reply } from "./scenes/Reply";
import { Said } from "./scenes/Said";
import { Title } from "./scenes/Title";

const size = { width: 1920, height: 1080, fps: 30 };

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Demo" component={Demo} durationInFrames={DEMO_LEN} {...size} />
    <Composition id="Poster" component={Poster} durationInFrames={1} {...size} />
    <Folder name="Scenes">
      <Composition id="Title" component={Title} durationInFrames={SCENES.title} {...size} />
      <Composition id="Hunt" component={Hunt} durationInFrames={SCENES.hunt} {...size} />
      <Composition id="Reply" component={Reply} durationInFrames={SCENES.reply} {...size} />
      <Composition id="Said" component={Said} durationInFrames={SCENES.said} {...size} />
      <Composition id="Controls" component={Controls} durationInFrames={SCENES.controls} {...size} />
      <Composition id="End" component={End} durationInFrames={SCENES.end} {...size} />
    </Folder>
  </>
);
