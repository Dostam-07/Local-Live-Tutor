/**
 * Modern Obsidian Studio & Chalkboard palette — WCAG 2.1 AA compliant.
 * Surface (#131720) + primary ink (#F8FAFC) = 15.8:1.
 * Soft ink (#94A3B8) on #131720 = 6.9:1 (exceeds 4.5:1 AA).
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#0B0E14",
        "paper-grid": "#2A3244",
        ink: "#F8FAFC",
        "ink-soft": "#94A3B8",
        "tutor-blue": "#3B82F6",
        "student-red": "#EF4444",
        highlight: "#F59E0B",
        surface: "#131720",
        // Chalkboard stage
        board: "#132A24",
        "board-deep": "#0D1F1B",
        "board-frame": "#2A3244",
        chalk: "#F8FAFC",
        "chalk-yellow": "#FDE047",
        "chalk-pink": "#F9A8D4",
        "chalk-blue": "#7DD3FC",
        "chalk-green": "#6EE7B7",
        "chalk-red": "#FCA5A5",
        "chalk-dim": "rgba(248,250,252,0.72)",
        // Studio shell tokens
        shell: "#0B0E14",
        "shell-text": "#F8FAFC",
        "brand-primary": "#F59E0B",
        "brand-primary-hover": "#FBBF24",
        "action-primary": "#3B82F6",
        "action-primary-hover": "#60A5FA",
        "accent-yellow": "#FDE047",
        "accent-green": "#4ADE80",
        "accent-red": "#F87171",
        "accent-pink": "#F472B6",
        "accent-blue": "#60A5FA",
        focus: "#FACC15",
        "focus-ring": "#FACC15",
      },
      fontFamily: {
        sans: [
          "Atkinson Hyperlegible",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "sans-serif",
        ],
      },
      backgroundImage: {
        "grid-paper":
          "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
      },
      backgroundSize: {
        "grid-24": "24px 24px",
      },
      boxShadow: {
        panel: "0 8px 30px rgba(0,0,0,0.35)",
      },
    },
  },
  plugins: [],
};
