import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DevModeToggle } from "@/components/dev-mode-toggle";
import { ModeProvider } from "@/components/mode-provider";
import { fontBody, fontDisplay, fontMono } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "François Grignon — Backend & Blockchain Engineer",
  description:
    "Personal resume site of François Grignon, Backend & Blockchain Engineer. Under construction.",
};

const fontVariables = [fontBody.variable, fontDisplay.variable, fontMono.variable].join(" ");

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" data-mode="default" className={fontVariables}>
      <body>
        <ModeProvider>
          <div className="site">{children}</div>
          {process.env.NODE_ENV !== "production" ? <DevModeToggle /> : null}
        </ModeProvider>
      </body>
    </html>
  );
}
