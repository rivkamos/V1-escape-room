import type { Metadata } from "next";
import type { ReactNode } from "react";
import { texts } from "../texts";
import { MuteToggle } from "./mute-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: texts.app.title,
  description: texts.app.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        <header className="site-header">
          <MuteToggle />
        </header>
        {children}
      </body>
    </html>
  );
}
