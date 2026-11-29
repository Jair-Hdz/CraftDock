import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    borderRadius: {
      none: "0px",
      sm: "0px",
      DEFAULT: "0px",
      md: "0px",
      lg: "0px",
      xl: "0px",
      "2xl": "0px",
      "3xl": "0px",
      full: "0px",
    },
    extend: {
      colors: {
        canvas: "#191A1E",
        sidebar: "#222328",
        surface: "#2B2D34",
        elevated: "#363942",
        terminal: "#0C0D10",
        "border-subtle": "#3D414D",
        "border-strong": "#4E5361",
        emerald: {
          mc: "#55C542",
          "mc-hover": "#44A834",
        },
        "text-primary": "#F4F4F6",
        "text-secondary": "#BCC2CF",
        "text-muted": "#8890A0",
      },
      fontFamily: {
        mc: ['"Minecraft"', '"Pixelify Sans"', '"Silkscreen"', "monospace"],
        inter: ['"Inter"', '"Segoe UI"', "system-ui", "sans-serif"],
        sans: ['"Pixelify Sans"', '"Segoe UI"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Cascadia Code"', "Consolas", "monospace"],
      },
      keyframes: {
        "fade-slide-up": {
          "0%": { opacity: "0", transform: "translateY(-10px) scale(0.99)" },
          "70%": { opacity: "1", transform: "translateY(2px) scale(1)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "block-place": {
          "0%": { opacity: "0", transform: "translateY(-14px) scale(0.97)" },
          "70%": { opacity: "1", transform: "translateY(2px) scale(1)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "pulse-ring": {
          "0%": { transform: "scale(0.95)", opacity: "0.75" },
          "70%": { transform: "scale(1.65)", opacity: "0" },
          "100%": { transform: "scale(1.65)", opacity: "0" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "damage-shake": {
          "0%, 100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-5px)" },
          "40%": { transform: "translateX(5px)" },
          "60%": { transform: "translateX(-3px)" },
          "80%": { transform: "translateX(2px)" },
        },
        "adv-slide-in": {
          "0%": { opacity: "0", transform: "translateX(110%)" },
          "75%": { opacity: "1", transform: "translateX(-5px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
      },
      animation: {
        "fade-slide-up": "fade-slide-up 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "block-place": "block-place 300ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "pulse-ring": "pulse-ring 2s cubic-bezier(0.24, 0, 0.38, 1) infinite",
        shimmer: "shimmer 1.6s linear infinite",
        "damage-shake": "damage-shake 320ms ease-in-out",
        "adv-slide-in": "adv-slide-in 300ms cubic-bezier(0.22, 1, 0.36, 1) both",
      },
    },
  },
  plugins: [],
} satisfies Config;
