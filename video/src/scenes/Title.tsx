import { AbsoluteFill, Interactive, interpolate, useCurrentFrame } from "remotion";
import { Logo, Wordmark } from "../parts";
import { C, clamp, out, sans } from "../theme";

export const Title = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: C.bg, justifyContent: "center", alignItems: "center", fontFamily: sans }}>
      <Interactive.Div
        name="Line 1"
        style={{
          fontSize: 120,
          fontWeight: 700,
          color: C.text,
          letterSpacing: "-.03em",
          opacity: interpolate(f, [8, 26], [0, 1], { ...clamp, easing: out }),
          translate: interpolate(f, [8, 26], ["0px 30px", "0px 0px"], { ...clamp, easing: out }),
        }}
      >
        Stop reading Claude.
      </Interactive.Div>
      <Interactive.Div
        name="Line 2"
        style={{
          fontSize: 120,
          fontWeight: 700,
          color: C.tealText,
          letterSpacing: "-.03em",
          display: "flex",
          alignItems: "center",
          gap: 30,
          opacity: interpolate(f, [40, 58], [0, 1], { ...clamp, easing: out }),
          translate: interpolate(f, [40, 58], ["0px 30px", "0px 0px"], { ...clamp, easing: out }),
        }}
      >
        <span>Listen with</span>
        <span style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <Logo size={118} />
          <Wordmark size={120} />
        </span>
      </Interactive.Div>
    </AbsoluteFill>
  );
};
