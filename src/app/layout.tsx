import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Suspense } from "react";
import { AgentDock } from "@/components/agents/agent-dock";
import { AssistantHost } from "@/components/squad/ai/assistant-host";
import { SiteHeader } from "@/components/shell/site-header";
import { FavouritesNotice } from "@/components/favourites/favourites-notice";
import { themeScript } from "@/components/shell/theme-toggle";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const barlow = Barlow({ variable: "--font-barlow", subsets: ["latin", "latin-ext", "vietnamese"], weight: ["400", "500", "600", "700"] });
const barlowCondensed = Barlow_Condensed({ variable: "--font-barlow-condensed", subsets: ["latin", "latin-ext", "vietnamese"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_AU" },
  twitter: { card: "summary_large_image" },
  appleWebApp: { title: SITE_NAME, capable: true, statusBarStyle: "black-translucent" },
  title: { default: "DLS Builder: Dream League Soccer player database & squad builder", template: "%s · DLS Builder" },
  description: "Search every Dream League Soccer card, simulate upgrades, compare players and build your squad on a real pitch.",
};
export const viewport: Viewport = {
  // The on-screen keyboard shrinks the page, so the assistant's message box stays above it.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#090d0b" },
    { media: "(prefers-color-scheme: light)", color: "#f3f5f0" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-AU" className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col">
        <NuqsAdapter>
          <a href="#main" className="sr-only z-50 rounded-lg bg-accent px-4 py-2 font-semibold text-accent-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 focus-visible:outline-none">{children}</main>
          <FavouritesNotice />
          <Suspense>
            <AgentDock />
            <AssistantHost />
          </Suspense>
          <footer className="border-t border-line pb-16">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-ink-3 lg:px-6">
              <p>Fan-made tool. Not affiliated with First Touch Games. Card data mirrored from public community sources.</p>
              <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1 max-lg:[&>a]:inline-flex max-lg:[&>a]:min-h-11 max-lg:[&>a]:items-center">
                <Link href="/glossary" className="hover:text-ink">Glossary</Link>
                <Link href="/seasons" className="hover:text-ink">Seasons &amp; events</Link>
                <Link href="/community" className="hover:text-ink">Community</Link>
                <Link href="/favourites" className="hover:text-ink">Favourites</Link>
                <a href="https://github.com/Lelekhoa1812/dls-builder" className="hover:text-ink">Source</a>
              </nav>
            </div>
          </footer>
        </NuqsAdapter>
        {/* Their scripts exist only on Vercel. */}
        {process.env.VERCEL && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  );
}
