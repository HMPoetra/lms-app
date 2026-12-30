import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/plus-jakarta-sans/400-italic.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/600-italic.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";

import { LMSProvider } from "@/context/LMSContext";
import { FeedbackProvider } from "@/context/FeedbackContext";
import { LanguageProvider } from "@/context/LanguageContext";
import { GlobalFeedbackHost, LMSFeedbackBridge } from "@/components/GlobalFeedbackHost";
import { MotionProvider } from "@/components/motion/MotionPrimitives";
import { AppShell } from "@/components/AppShell";
import { NavigationProgressOverlay } from "@/components/LoadingIndicators";
import { GlobalApiLoadingBridge, GlobalLoading } from "@/components/loading";
import { PageSecurityShield } from "@/components/PageSecurityShield";
import { UmamiAnalytics } from "@/components/integrations/UmamiAnalytics";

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
                <UmamiAnalytics />
                <NavigationProgressOverlay />
                <GlobalApiLoadingBridge />
                <GlobalLoading />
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
