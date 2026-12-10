import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Pixelify_Sans } from "next/font/google";
import { MotionProvider } from "@/lib/motion/MotionProvider";
import { SectionNav } from "@/components/SectionNav";
import { EffectsIsland } from "@/lib/motion/EffectsIsland";
import { ContactLinks } from "@/components/ContactLinks";
import { BOOT_INIT_SCRIPT, BootScreen } from "@/components/boot/BootScreen";
import { SoundToggle } from "@/lib/sound/SoundToggle";
import { ThemeToggle } from "@/lib/theme/ThemeToggle";
import { THEME_COLORS, THEME_INIT_SCRIPT } from "@/lib/theme/theme";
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
  // The pre-paint script and the toggle re-point both at the chosen theme.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${jetbrainsMono.variable} ${pixelify.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_INIT_SCRIPT }} />
      </head>
      <body>
        <BootScreen />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <MotionProvider>
          <header className={`site-header ${styles.header}`}>
            <a className={styles.home} href="#main">
              ~/shreyit
            </a>
            <SectionNav />
            <div className={styles.tools}>
              <ThemeToggle />
              <SoundToggle />
            </div>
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
