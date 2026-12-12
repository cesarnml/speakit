import { AbsoluteFill, Interactive, interpolate, useCurrentFrame } from "remotion";
import { Caption } from "../parts";
import { C, clamp, out, sans } from "../theme";

// Claude's own speaker icon only shows on hover: one click per reply, every reply.
const MSGS = [
  "Added the retry to the upload worker and updated the test.",
  "The build fails because the lockfile is out of date. Run npm install.",
  "Done. All 42 tests pass.",
];
const STEP = 26; // frames per click
const FIRST = 14;

const Speaker = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 16 16" width={30} height={30} style={{ color: on ? C.tealText : C.muted, opacity: on ? 1 : 0 }}>
    <path d="M2 6h3l4-3v10L5 10H2z" fill="currentColor" />
    <path d="M11 5.5q2 2.5 0 5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
  </svg>
);

export const Hunt = () => {
  const f = useCurrentFrame();
  const active = Math.min(MSGS.length - 1, Math.max(0, Math.floor((f - FIRST) / STEP)));
  const clicks = Math.max(0, Math.min(MSGS.length, Math.floor((f - FIRST - 14) / STEP) + 1));
  const rowY = (i: number) => 320 + i * 150;
  // The cursor glides to each reply's speaker icon.
  const cy = interpolate(
    f,
    [FIRST, FIRST + 10, FIRST + STEP, FIRST + STEP + 10, FIRST + 2 * STEP, FIRST + 2 * STEP + 10],
    [rowY(0) - 60, rowY(0) + 20, rowY(0) + 20, rowY(1) + 20, rowY(1) + 20, rowY(2) + 20],
    { ...clamp, easing: out },
  );
  const ending = interpolate(f, [FIRST + 3 * STEP, FIRST + 3 * STEP + 14], [0, 1], { ...clamp, easing: out });
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, padding: "110px 160px" }}>
      <Caption style={{ fontSize: 56 }}>
        Claude's speaker icon: <span style={{ color: C.muted }}>hover, find it, click. Every reply.</span>
      </Caption>
      {MSGS.map((m, i) => (
        <div
          key={m}
          style={{
            position: "absolute",
            left: 160,
            top: rowY(i),
            width: 1240,
            display: "flex",
            alignItems: "center",
            gap: 18,
            padding: "22px 28px",
            borderRadius: 14,
            background: i === active && f >= FIRST ? C.surface : "transparent",
            border: `1px solid ${C.line}`,
            fontSize: 34,
            color: C.text,
          }}
        >
          <span style={{ flex: 1 }}>{m}</span>
          <Speaker on={i === active && f >= FIRST} />
        </div>
      ))}
      <svg
        viewBox="0 0 16 20"
        width={34}
        height={42}
        style={{ position: "absolute", left: 1345, top: cy, opacity: 1 - ending }}
      >
        <path d="M1 1v15l4-4 3 7 3-1-3-7h6z" fill="#fff" stroke="#14181A" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
      <div style={{ position: "absolute", right: 160, top: 360, textAlign: "right" }}>
        <div style={{ fontSize: 150, fontWeight: 700, color: C.text, lineHeight: 1 }}>{clicks}</div>
        <div style={{ fontSize: 30, color: C.muted }}>clicks on the speaker</div>
        <Interactive.Div
          name="Zero"
          style={{ marginTop: 50, opacity: ending, translate: interpolate(ending, [0, 1], ["0px 20px", "0px 0px"]) }}
        >
          <div style={{ fontSize: 150, fontWeight: 700, color: C.tealText, lineHeight: 1 }}>0</div>
          <div style={{ fontSize: 30, color: C.tealText }}>with SpeakIt</div>
        </Interactive.Div>
      </div>
    </AbsoluteFill>
  );
};
