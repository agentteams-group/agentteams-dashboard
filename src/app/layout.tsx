import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { buildThemeInitScript } from "@/lib/theme/init-script";
import { THEME_STORAGE_KEY } from "@/lib/theme/types";
import { ClientAuthInstaller } from "@/components/client-auth-installer";
import { FocusModality } from "@/components/focus-modality";
import { ZhLocalizer } from "@/components/zh-localizer";

const geistSans = GeistSans;
const geistMono = GeistMono;

// Applies the persisted theme before first paint (no flash on reload).
const themeInitScript = buildThemeInitScript(THEME_STORAGE_KEY);

export const metadata: Metadata = {
  title: "AgentTeams 控制台 - AI 集群管理面板",
  description: "AgentTeams 控制台，用于管理智能体、团队、管理者及基础设施",
  icons: {
    icon: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/agentteams-logo.svg`,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className={`${geistSans.variable} ${geistMono.variable} font-sans`} suppressHydrationWarning>
      <head>
        {/* Apply the persisted theme before first paint (no FOUC). */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body
        className="antialiased"
      >
        <ClientAuthInstaller />
        <FocusModality />
        <ZhLocalizer />
        {children}
      </body>
    </html>
  );
}
