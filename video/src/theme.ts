import { loadFont as loadSans } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { Easing } from "remotion";

// The site's dark palette (site/site.css).
export const C = {
  bg: "#14181A",
  surface: "#1B2124",
  raised: "#242C30",
  line: "#2F393D",
  text: "#ECEAE3",
  muted: "#9EA8AB",
  teal: "#13A08F",
  tealText: "#4FD1BE",
  hl: "rgba(79, 209, 190, .28)",
  shell: "#0F1315",
};

export const sans = loadSans("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

export const FPS = 30;
export const out = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
