'use client';

import { useEffect } from 'react';
import { NativeSelect } from '@/components/ui/native-select';
import { useDashboardLocale } from '@/lib/dashboard-locale';

export function DashboardDocumentLanguage() {
  const { locale } = useDashboardLocale();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return null;
}

export function LocaleSelect() {
  const { t: translate, locale, setLocale } = useDashboardLocale();

  return (
    <label className="flex items-center gap-2 text-sm">
      <span>{locale === 'en' ? 'Language' : translate('语言')}</span>
      <NativeSelect
        value={locale}
        onChange={event => setLocale(event.target.value === 'en' ? 'en' : 'zh-CN')}
        className="min-w-28 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground"
      >
        <option value="zh-CN" lang="zh-CN">{translate('简体中文')}</option>
        <option value="en" lang="en">English</option>
      </NativeSelect>
    </label>
  );
}
