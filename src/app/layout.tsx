import type { Metadata } from "next";
import "./globals.css";

import { LMSProvider } from "@/context/LMSContext";
import { FeedbackProvider } from "@/context/FeedbackContext";
import { LanguageProvider } from "@/context/LanguageContext";
import { GlobalFeedbackHost, LMSFeedbackBridge } from "@/components/GlobalFeedbackHost";
import { MotionProvider } from "@/components/motion/MotionPrimitives";
import { AppShell } from "@/components/AppShell";
import { NavigationProgressOverlay } from "@/components/LoadingIndicators";
import { PageSecurityShield } from "@/components/PageSecurityShield";

export const metadata: Metadata = {
  title: "MEGAVISION Training Center",
  description:
    "MEGAVISION Training Center: Learning Management System (LMS) & Pelatihan Operasional Telekomunikasi 2026 dengan Dynamic Quiz Weighting Engine, TTS Interaktif, Games SOP, dan RBAC 4 Peran.",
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
          <LanguageProvider>
            <FeedbackProvider>
              <LMSProvider>
                <LMSFeedbackBridge />
                <PageSecurityShield />
                <NavigationProgressOverlay />
                <GlobalFeedbackHost />
                <AppShell>{children}</AppShell>
              </LMSProvider>
            </FeedbackProvider>
          </LanguageProvider>
        </MotionProvider>
      </body>
    </html>
  );
}
