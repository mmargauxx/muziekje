import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Editorial display face — self-hosted local font.
const displaySerif = localFont({
  src: "./fonts/snoopy_reg-webfont.otf",
  variable: "--font-display-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Muziekje — Spotify → Qobuz",
  description: "Zet je Spotify-bibliotheek over naar Qobuz",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="nl"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${displaySerif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
