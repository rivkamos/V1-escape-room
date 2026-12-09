import type { Metadata } from "next";
import type { ReactNode } from "react";
import { texts } from "../texts";
import "./globals.css";

export const metadata: Metadata = {
  title: texts.app.title,
  description: texts.app.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
