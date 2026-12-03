'use client';

import { Check, Languages } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { $t, getLocale, LOCALES, setLocale, type Locale } from '@/lib/i18n';

/** Each language is always shown in its own script, whatever the active locale. */
const LANGUAGE_NAMES: Record<Locale, string> = {
  'zh-CN': '简体中文',
  en: 'English',
};

/**
 * Header control that switches the UI language. The choice lives in a cookie
 * (see `setLocale`), so the server renders the next page in the same language.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const current = getLocale();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={className ?? 'h-9 w-9'}
          aria-label={$t('components.language-switcher.LanguageSwitcher.1')}
          title={$t('components.language-switcher.LanguageSwitcher.1')}
          data-testid="language-switcher"
        >
          <Languages className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel>{$t('components.language-switcher.LanguageSwitcher.1')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {LOCALES.map((locale) => (
          <DropdownMenuItem
            key={locale}
            lang={locale}
            onSelect={() => setLocale(locale)}
            aria-current={locale === current ? 'true' : undefined}
          >
            <Check className={`mr-2 h-4 w-4 ${locale === current ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
            {LANGUAGE_NAMES[locale]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
