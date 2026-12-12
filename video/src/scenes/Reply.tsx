import { Audio } from "@remotion/media";
import { AbsoluteFill, Interactive, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Band, Caption } from "../parts";
import { C, clamp, FPS, mono, out, sans } from "../theme";

// The site's demo reply (site/index.html), and what SpeakIt sends to the voice for each word.
const REPLY: [string, string?, "code"?][] = [
  ["Done."], ["I"], ["fixed"], ["the"], ["regex", "rej ex"], ["in"], ["the"], ["login"], ["form,"], ["ran"], ["npm test,", "N P M test,", "code"],
  ["and"], ["pushed"], ["it"], ["to"], ["GitHub.", "git hub."], ["Everything"], ["passes."],
  ["And"], ["you"], ["didn't"], ["read"], ["a"], ["word"], ["of"], ["this:"], ["SpeakIt"], ["read", "red"], ["it"], ["to"], ["you."],
  ["Keep"], ["your"], ["eyes"], ["on"], ["your"], ["code."], ["I'll"], ["do"], ["the"], ["talking."],
];
const CLIP = 13.367; // seconds, audio/reply-listen.m4a
const AUDIO_AT = 36; // frame the voice starts
const SPOKEN_LEN = REPLY.map(([w, s]) => s ?? w).join(" ").length;
const STARTS: number[] = [];
{
  let pos = 0;
  for (const [w, s] of REPLY) {
    STARTS.push(pos);
    pos += (s ?? w).length + 1;
  }
}

export const Reply = () => {
  const f = useCurrentFrame();
  const t = (f - AUDIO_AT) / FPS; // seconds into the clip
  const c = (t / CLIP) * SPOKEN_LEN;
  let now = -1;
  if (t >= 0 && t <= CLIP) {
    now = 0;
    while (now + 1 < STARTS.length && STARTS[now + 1] <= c) now++;
  }
  const progress = Math.max(0, Math.min(1, t / CLIP));
  const secs = Math.max(0, Math.min(13, Math.floor(t)));
  const fix = now >= 0 ? REPLY[now] : undefined;
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: sans, alignItems: "center", paddingTop: 90 }}>
      <Sequence from={AUDIO_AT} layout="none">
        <Audio src={staticFile("audio/reply-listen.m4a")} />
      </Sequence>
      <Caption style={{ fontSize: 60, textAlign: "center" }}>
        Every reply, read aloud <span style={{ color: C.tealText }}>the moment it's done.</span>
      </Caption>
      <div
        style={{
          marginTop: 60,
          width: 1400,
          background: C.surface,
          border: `1px solid ${C.line}`,
          borderRadius: 20,
          overflow: "hidden",
          boxShadow: "0 40px 120px rgba(0,0,0,.45)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 22px", background: C.shell, color: C.muted, fontSize: 20 }}>
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <i style={{ width: 14, height: 14, borderRadius: 7, background: "#3a4448" }} />
          <span style={{ marginLeft: 14 }}>Claude Code</span>
        </div>
        <div style={{ padding: "34px 44px 20px", minHeight: 340 }}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <span style={{ background: C.raised, padding: "12px 20px", borderRadius: 14, fontSize: 28, color: C.text }}>
              Done yet? Give me the short version.
            </span>
          </div>
          <Interactive.Div
            name="Reply text"
            style={{
              marginTop: 30,
              fontSize: 34,
              lineHeight: 1.55,
              color: C.text,
              opacity: interpolate(f, [6, 20], [0, 1], { ...clamp, easing: out }),
            }}
          >
            {REPLY.map(([w, , kind], i) => {
              const style: React.CSSProperties = {
                background: i === now ? C.hl : "transparent",
                borderRadius: 6,
                padding: "0 3px",
                ...(kind === "code" ? { fontFamily: mono, fontSize: 30, color: C.tealText } : {}),
              };
              return (
                <span key={i}>
                  <span style={style}>{w}</span>{" "}
                </span>
              );
            })}
          </Interactive.Div>
        </div>
        <Interactive.Div
          name="Band"
          style={{
            padding: "0 28px 14px",
            opacity: interpolate(f, [18, 30], [0, 1], { ...clamp, easing: out }),
            translate: interpolate(f, [18, 30], ["0px 16px", "0px 0px"], { ...clamp, easing: out }),
          }}
        >
          <Band progress={progress} time={`0:${String(secs).padStart(2, "0")} / 0:13`} playing={t >= 0 && t < CLIP} scale={1.25} />
        </Interactive.Div>
        <div style={{ margin: "0 28px 26px", padding: "16px 20px", border: `1px solid ${C.line}`, borderRadius: 12, color: C.muted, fontSize: 24 }}>
          Reply to Claude…
        </div>
      </div>
      <div style={{ marginTop: 34, height: 60, fontSize: 34, color: C.muted, fontFamily: sans }}>
        {fix?.[1] ? (
          <span>
            <span style={{ fontFamily: mono, color: C.text }}>{fix[0].replace(/[.,]$/, "")}</span>
            {"  →  "}
            <span style={{ color: C.tealText, fontStyle: "italic" }}>“{fix[1].replace(/[.,]$/, "")}”</span>
          </span>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
