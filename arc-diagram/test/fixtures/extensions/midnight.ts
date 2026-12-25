import type { Extension } from "arc-diagram";

export default ((arc) => {
  arc.registerTheme({
    name: "midnight",
    label: "Midnight",
    description: "Navy paper and a gold accent.",
    defaultMode: "dark",
    light: {
      paper: "#f7f8fc",
      paper2: "#ffffff",
      ink: "#10142b",
      inkStrong: "#ffffff",
      muted: "#525a7a",
      soft: "#5f6686",
      rule: "rgba(16,20,43,0.12)",
      ruleSolid: "#dfe2ee",
      accent: "#8a5a00",
      accentTint: "rgba(138,90,0,0.08)",
      link: "#1a56b8",
      backendFill: "#ffffff",
    },
    dark: {
      paper: "#0b1026",
      paper2: "#131a38",
      ink: "#eef1ff",
      inkStrong: "#ffffff",
      muted: "#a3acd0",
      soft: "#8f99c2",
      rule: "rgba(238,241,255,0.14)",
      ruleSolid: "#283057",
      accent: "#ffc94d",
      accentTint: "rgba(255,201,77,0.12)",
      link: "#7db0ff",
      backendFill: "#131a38",
    },
  });
}) satisfies Extension;
