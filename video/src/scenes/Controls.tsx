import { AbsoluteFill, Interactive, interpolate, useCurrentFrame } from "remotion";
import { Band, Caption, Kbd } from "../parts";
import { C, clamp, out, sans } from "../theme";

// The player's controls, then quiet mode and the shortcut. Silent: it's a tour of the UI.
export const Controls = () => {
  const f = useCurrentFrame();
  // 0-30 playing; 30-55 scrub ahead; 55-80 pause; 80-105 speed; 110+ shortcut.
  const progress = interpolate(f, [0, 30, 42, 80, 105], [0.22, 0.27, 0.62, 0.62, 0.66], clamp);
  const playing = !(f >= 58 && f < 80);
  const speed = f >= 88 ? "1.25×" : "1×";
  const highlight = f >= 30 && f < 55 ? "bar" : f >= 55 && f < 80 ? "pause" : f >= 80 && f < 106 ? "speed" : null;
  const label =
    f < 55 ? "Scrub it." : f < 80 ? "Pause it." : f < 106 ? "Speed it up." : "";
  const keys = interpolate(f, [110, 124], [0, 1], { ...clamp, easing: out });
  const down = f >= 140 && f < 152;
  const secs = Math.round(progress * 132);
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, alignItems: "center", paddingTop: 110 }}>
      <Caption style={{ textAlign: "center" }}>
        A player above the prompt, <span style={{ color: C.tealText }}>right where you're looking.</span>
      </Caption>
      <div style={{ marginTop: 120, width: 1500 }}>
        <Band
          progress={progress}
          time={`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} / 2:12`}
          playing={playing}
          speed={speed}
          scale={2.2}
          highlight={highlight}
        />
      </div>
      <div style={{ marginTop: 50, height: 60, fontSize: 48, color: C.tealText, fontWeight: 600 }}>{label}</div>
      <Interactive.Div
        name="Shortcut"
        style={{
          position: "absolute",
          top: 640,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 34,
          opacity: keys,
          translate: interpolate(keys, [0, 1], ["0px 30px", "0px 0px"]),
        }}
      >
        <div style={{ display: "flex", gap: 18 }}>
          <Kbd size={64} down={down}>⌃</Kbd>
          <Kbd size={64} down={down}>⌥</Kbd>
          <Kbd size={64} down={down}>P</Kbd>
        </div>
        <div style={{ fontSize: 44, color: C.text }}>
          Quiet mode: replies wait until you press <span style={{ color: C.tealText }}>Control-Option-P</span>.
        </div>
      </Interactive.Div>
    </AbsoluteFill>
  );
};
