import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], style: ["normal", "italic"] });
const display = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "BriefReady: turn a vague request into an honest brief",
  description:
    "Paste a client's project request. BriefReady separates what is confirmed from what is unclear or missing, quotes the client's own words, and drafts a brief, a checklist and the questions to send back.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f4f0" },
    { media: "(prefers-color-scheme: dark)", color: "#07090e" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-GB"
      className={`${geistSans.variable} ${geistMono.variable} ${serif.variable} ${display.variable} h-full antialiased`}
    >
      <body className="grain min-h-full flex flex-col">
        <div className="aurora" aria-hidden />
        <div className="grid-fade" aria-hidden />
        {children}
      </body>
    </html>
  );
}
