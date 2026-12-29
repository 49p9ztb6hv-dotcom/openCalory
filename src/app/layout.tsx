import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { PwaRegister } from "@/components/shell/pwa-register";
import { StorageHealthBanner } from "@/components/shell/storage-health-banner";
import { MidnightRolloverSync } from "@/components/shell/midnight-rollover-sync";
import { VisualViewportSync } from "@/components/shell/visual-viewport-sync";
import { AppBootGate } from "@/components/shell/app-boot-gate";
import { RuntimeConfigProvider } from "@/components/config/runtime-config-provider";
import { MotionRoot } from "@/components/motion/motion-primitives";
import { RouteDirectionProvider } from "@/components/motion/route-direction-context";
import { OptionalVercelAnalytics } from "@/components/telemetry/optional-vercel-analytics";
import { ClientErrorMonitor } from "@/components/telemetry/client-error-monitor";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "openCalory - Adherence-Neutral Macro & Calorie Tracker",
  description: "100% free, offline-first calorie and macro tracking with AI meal scanning and adherence-neutral analytics.",
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    title: "openCalory - Adherence-Neutral Macro & Calorie Tracker",
    description: "Offline-first, open-source calorie, macro, and micronutrient tracker built for privacy and self-hosting.",
    siteName: "openCalory",
  },
  twitter: {
    card: "summary_large_image",
    title: "openCalory - Adherence-Neutral Macro & Calorie Tracker",
    description: "Offline-first, open-source calorie, macro, and micronutrient tracker.",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "openCalory",
  },
  formatDetection: {
    telephone: false,
    date: false,
    email: false,
    address: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
        <ThemeProvider defaultTheme="dark">
          <RuntimeConfigProvider>
            <MotionRoot>
              <RouteDirectionProvider>
                <PwaRegister />
                <ClientErrorMonitor />
                <StorageHealthBanner />
                <MidnightRolloverSync />
                <VisualViewportSync />
                <AppBootGate>{children}</AppBootGate>
              </RouteDirectionProvider>
            </MotionRoot>
            <OptionalVercelAnalytics />
          </RuntimeConfigProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
