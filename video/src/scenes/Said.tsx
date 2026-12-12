import { Audio } from "@remotion/media";
import { AbsoluteFill, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Caption } from "../parts";
import { C, clamp, mono, out, sans } from "../theme";

// Real clips from the site: the word as written, then as SpeakIt sends it (SayIt, Phonon model).
const PAIRS = [
  { term: "SQLite", said: "sequel lite", raw: "raw-sqlite", ours: "ours-sqlite" },
  { term: "stderr", said: "standard error", raw: "raw-stderr", ours: "ours-stderr" },
  { term: "fn", said: "function", raw: "raw-fn", ours: "ours-fn" },
];
export const INTRO = 24;
export const PAIR = 100; // frames per pair
const RAW_AT = 10;
const OURS_AT = 56;

const Pair = ({ term, said, raw, ours }: (typeof PAIRS)[number]) => {
  const f = useCurrentFrame();
  const a = interpolate(f, [0, 10], [0, 1], { ...clamp, easing: out });
  const rawOn = f >= RAW_AT && f < OURS_AT;
  const oursOn = f >= OURS_AT;
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: a }}>
      <Sequence from={RAW_AT} layout="none">
        <Audio src={staticFile(`audio/${raw}.m4a`)} />
      </Sequence>
      <Sequence from={OURS_AT} layout="none">
        <Audio src={staticFile(`audio/${ours}.m4a`)} />
      </Sequence>
      <div style={{ fontFamily: mono, fontSize: 170, color: C.text, marginTop: 40 }}>{term}</div>
      <div style={{ display: "flex", gap: 60, marginTop: 50, fontSize: 40 }}>
        <div
          style={{
            padding: "18px 34px",
            borderRadius: 14,
            border: `2px solid ${rawOn ? C.muted : C.line}`,
            color: rawOn ? C.text : C.muted,
            opacity: f >= RAW_AT ? 1 : 0.4,
          }}
        >
          🔈 As written
        </div>
        <div
          style={{
            padding: "18px 34px",
            borderRadius: 14,
            border: `2px solid ${oursOn ? C.tealText : C.line}`,
            background: oursOn ? "rgba(19,160,143,.15)" : "transparent",
            color: oursOn ? C.tealText : C.muted,
            opacity: oursOn ? 1 : 0.4,
          }}
        >
          🔊 SpeakIt: <i>“{said}”</i>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Said = () => (
  <AbsoluteFill style={{ background: C.bg, fontFamily: sans, alignItems: "center", paddingTop: 110 }}>
    <Caption style={{ textAlign: "center" }}>
      Said the way <span style={{ color: C.tealText }}>developers</span> say it.
    </Caption>
    {PAIRS.map((p, i) => (
      <Sequence key={p.term} from={INTRO + i * PAIR} durationInFrames={PAIR} layout="absolute-fill" name={p.term}>
        <Pair {...p} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
export const SAID_LEN = INTRO + PAIRS.length * PAIR + 6;
