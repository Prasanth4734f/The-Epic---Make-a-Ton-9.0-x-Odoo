import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        forest: {
          50: "#EEF6F1",
          100: "#D5E8DC",
          200: "#ACD1BA",
          300: "#79B290",
          400: "#499068",
          500: "#286F48",
          600: "#1D5637",
          700: "#16432B",
          800: "#143624",
          900: "#0F291B",
          950: "#091810",
        },
        limeaccent: {
          50: "#F7FEE7",
          100: "#ECFCCB",
          200: "#D9F99D",
          300: "#BEF264",
          400: "#A3E635",
          500: "#84CC16",
          600: "#65A30D",
        },
        cream: {
          50: "#FCFDF9",
          100: "#F7F8F3",
          200: "#EFF1E8",
          300: "#E1E5D6",
        },
        earth: {
          50: "#FBF5EE",
          100: "#F5E6D3",
          200: "#E8CAA5",
          400: "#D48A4B",
          500: "#C26D2D",
          600: "#A35620",
        },
        charcoal: {
          900: "#171E19",
          800: "#242E27",
          700: "#37433A",
          600: "#4C5B50",
          500: "#66766A",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-outfit)", "var(--font-inter)", "system-ui", "sans-serif"],
        editorial: ["var(--font-fraunces)", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 41, 27, 0.04), 0 8px 24px -8px rgba(15, 41, 27, 0.08)",
        "card-3d": "0 2px 0 rgba(15, 41, 27, 0.08), 0 14px 30px -12px rgba(15, 41, 27, 0.14)",
        "btn-3d": "0 3px 0 #0F291B, 0 8px 16px -6px rgba(15, 41, 27, 0.35)",
        "lime-3d": "0 3px 0 #65A30D, 0 8px 16px -6px rgba(132, 204, 22, 0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
