import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";

// latin-ext is required for French accents (é, è, ç, à, ù, œ…). Keep both subsets on every
// family: the terminal personality uses JetBrains Mono for all text.
export const fontBody = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

export const fontDisplay = Newsreader({
  subsets: ["latin", "latin-ext"],
  variable: "--font-newsreader",
  display: "swap",
});

export const fontMono = JetBrains_Mono({
  subsets: ["latin", "latin-ext"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});
