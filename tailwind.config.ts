import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        navy: { 950: "#101c2c", 900: "#17263a", 800: "#20364f" },
        brand: { 50: "#eef6f2", 100: "#dcece3", 500: "#23845a", 600: "#1b704b", 700: "#165b3e" }
      },
      boxShadow: { soft: "0 8px 30px rgba(15, 23, 42, 0.06)" }
    }
  },
  plugins: []
};

export default config;