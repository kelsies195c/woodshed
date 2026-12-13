import type { Metadata, Viewport } from "next";
import "@fontsource/young-serif/400.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Woodshed: ask how to play it, get a practice screen",
  description: "An instrument practice room. Every question becomes its own playable practice screen, built with OpenUI.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1c1411" };

// The flag tells @openuidev/react-lang its dev-only devtools overlay is already mounted, so it stays off the screen.
const themeScript = `globalThis[Symbol.for("openui.devtools.autoMount")]=true;try{var t=localStorage.getItem("woodshed.theme");document.documentElement.dataset.theme=t||"dark"}catch(e){document.documentElement.dataset.theme="dark"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
