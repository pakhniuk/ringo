import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ringo: AI receptionist",
  description: "An AI agent that books appointments over chat, and soon over the phone.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
