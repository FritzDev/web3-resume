import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "François Grignon — Backend & Blockchain Engineer",
  description:
    "Personal resume site of François Grignon, Backend & Blockchain Engineer. Under construction.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" data-mode="default">
      <body>{children}</body>
    </html>
  );
}
