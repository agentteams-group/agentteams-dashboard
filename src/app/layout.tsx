import type { Metadata } from "next";
import { cookies } from "next/headers";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { buildThemeInitScript } from "@/lib/theme/init-script";
import { THEME_STORAGE_KEY } from "@/lib/theme/types";
import { ClientAuthInstaller } from "@/components/client-auth-installer";
import { $t, LOCALE_COOKIE, DEFAULT_LOCALE, isLocale } from '@/lib/i18n';

const geistSans = GeistSans;
const geistMono = GeistMono;

// Applies the persisted theme before first paint (no flash on reload).
const themeInitScript = buildThemeInitScript(THEME_STORAGE_KEY);

export const metadata: Metadata = {
  get title() { return $t('app.layout.metadata.1'); },
  get description() { return $t('app.layout.metadata.2'); },
  icons: {
    icon: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/agentteams-logo.svg`,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reading the cookie also renders every page per request, so server and
  // client agree on the language during hydration.
  const requested = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(requested) ? requested : DEFAULT_LOCALE;
  return (
    <html lang={locale} className={`${geistSans.variable} ${geistMono.variable} font-sans`} suppressHydrationWarning>
      <head>
        {/* Apply the persisted theme before first paint (no FOUC). */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body
        className="antialiased"
      >
        <ClientAuthInstaller />
        {children}
      </body>
    </html>
  );
}
