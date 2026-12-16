import { Composition, Folder } from "remotion";
import { Demo, DEMO_LEN, SCENES } from "./Demo";
import { Poster } from "./Poster";
import { PANEL_LEN, PANEL_SCENES, PanelPoster, PanelVideo, Scenes as PanelScenes } from "./panel/PanelVideo";
import { PanelSound, SOUND_LEN } from "./panel/PanelSound";
import { DevtoCover } from "./panel/DevtoCover";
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
    <Composition id="Panel" component={PanelVideo} durationInFrames={PANEL_LEN} {...size} />
    <Composition id="PanelSound" component={PanelSound} durationInFrames={SOUND_LEN} {...size} />
    <Composition id="DevtoCover" component={DevtoCover} durationInFrames={1} width={2000} height={840} fps={30} defaultProps={{ art: "cover/art-1.png" }} />
    <Composition id="PanelPoster" component={PanelPoster} durationInFrames={1} {...size} />
    <Folder name="PanelScenes">
      <Composition id="PanelIntro" component={PanelScenes.Intro} durationInFrames={PANEL_SCENES.intro} {...size} />
      <Composition id="PanelDesk" component={PanelScenes.Desk} durationInFrames={PANEL_SCENES.desk} {...size} />
      <Composition id="PanelModes" component={PanelScenes.Modes} durationInFrames={PANEL_SCENES.modes} {...size} />
      <Composition id="PanelOutro" component={PanelScenes.Outro} durationInFrames={PANEL_SCENES.outro} {...size} />
    </Folder>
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
