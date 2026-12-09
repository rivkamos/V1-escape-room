import type { Metadata } from "next";
import { Frank_Ruhl_Libre, Heebo } from "next/font/google";
import type { ReactNode } from "react";
import { texts } from "../texts";
import { MuteToggle } from "./mute-toggle";
import "./globals.css";

// Self-hosted at build time by next/font (SIL Open Font License); globals.css uses the variables.
const heebo = Heebo({ subsets: ["hebrew", "latin"], display: "swap", variable: "--font-heebo" });
const frankRuhl = Frank_Ruhl_Libre({ subsets: ["hebrew", "latin"], display: "swap", variable: "--font-frank-ruhl" });

export const metadata: Metadata = {
  title: texts.app.title,
  description: texts.app.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} ${frankRuhl.variable}`}>
      <body>
        <header className="site-header">
          <MuteToggle />
        </header>
        {children}
      </body>
    </html>
  );
}
