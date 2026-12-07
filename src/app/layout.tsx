import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { buildThemeInitScript } from "@/lib/theme/init-script";
import { THEME_STORAGE_KEY } from "@/lib/theme/types";
import { ClientAuthInstaller } from "@/components/client-auth-installer";
import { DashboardDocumentLanguage } from "@/components/dashboard/locale-select";

const geistSans = GeistSans;
const geistMono = GeistMono;

// Applies the persisted theme before first paint (no flash on reload).
const themeInitScript = buildThemeInitScript(THEME_STORAGE_KEY);

export const metadata: Metadata = {
  title: "AgentTeams Dashboard",
  description: "Manage Workers, Teams, Managers, and infrastructure in AgentTeams.",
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
        <DashboardDocumentLanguage />
        {children}
      </body>
    </html>
  );
}
