import type { Metadata } from "next";
import "./globals.css";
import "@fortawesome/fontawesome-svg-core/styles.css";
import { config } from "@fortawesome/fontawesome-svg-core";
config.autoAddCss = false;

import { LMSProvider } from "@/context/LMSContext";
import { FeedbackProvider } from "@/context/FeedbackContext";
import { GlobalFeedbackHost, LMSFeedbackBridge } from "@/components/GlobalFeedbackHost";
import { MotionProvider } from "@/components/motion/MotionPrimitives";
import { AppShell } from "@/components/AppShell";
import { NavigationProgressOverlay } from "@/components/LoadingIndicators";

export const metadata: Metadata = {
  title: "MEGAVISION Training Center 2026 | LMS & Pelatihan Operasional",
  description:
    "MEGAVISION Training Center: Learning Management System (LMS) & Pelatihan Operasional Telekomunikasi 2026 dengan Dynamic Quiz Weighting Engine, TTS Interaktif, Games SOP, dan RBAC 5 Aktor.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <MotionProvider>
          <FeedbackProvider>
            <LMSProvider>
              <LMSFeedbackBridge />
              <NavigationProgressOverlay />
              <GlobalFeedbackHost />
              <AppShell>{children}</AppShell>
            </LMSProvider>
          </FeedbackProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
