import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Pixelify_Sans } from "next/font/google";
import { MotionProvider } from "@/lib/motion/MotionProvider";
import { SectionNav } from "@/components/SectionNav";
import { EffectsIsland } from "@/lib/motion/EffectsIsland";
import { ContactLinks } from "@/components/ContactLinks";
import { BOOT_INIT_SCRIPT, BootScreen } from "@/components/boot/BootScreen";
import { AmbientIsland } from "@/components/ambient/AmbientIsland";
import { SoundToggle } from "@/lib/sound/SoundToggle";
import { SoundUnlock } from "@/lib/sound/SoundUnlock";
import styles from "@/components/SectionNav.module.css";
import "lenis/dist/lenis.css";
import "./globals.css";

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

// Section headings only; swapped in without blocking text.
const pixelify = Pixelify_Sans({
  variable: "--font-pixel",
  subsets: ["latin"],
  display: "swap",
});

const title = "Shreyit Sinha";
const description = "Personal portfolio of Shreyit Sinha.";

export const metadata: Metadata = {
  // Explicit URL first (custom domain, other hosts), then Vercel's
  // production domain, so share previews never point at localhost.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ??
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : "http://localhost:3000"),
  ),
  title,
  description,
  openGraph: {
    title,
    description,
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#050507",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${jetbrainsMono.variable} ${pixelify.variable}`}
      style={{ colorScheme: "dark" }}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_INIT_SCRIPT }} />
      </head>
      <body>
        <BootScreen />
        {/* Behind everything, outside <main>: it must never paint over content. */}
        <AmbientIsland />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <MotionProvider>
          <header className={`site-header ${styles.header}`}>
            <a className={styles.home} href="#main">
              ~/shreyit
            </a>
            <SectionNav />
            <SoundToggle />
          </header>
          <SoundUnlock />
          <EffectsIsland />
          <main id="main" className="site-main">
            {children}
          </main>
          <footer className="site-footer site-footer--stacked">
            <ContactLinks />
            <span>&copy; Shreyit Sinha</span>
          </footer>
        </MotionProvider>
      </body>
    </html>
  );
}
