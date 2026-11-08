import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0b1118",
        panel: "#111b26",
        line: "#243242",
        muted: "#91a0b2",
        mint: "#66e3b4"
      },
      boxShadow: {
        glow: "0 0 70px rgba(102,227,180,.12)"
      }
    }
  },
  plugins: []
};

export default config;
