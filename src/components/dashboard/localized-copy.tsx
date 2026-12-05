'use client';

import { useDashboardLocale } from '@/lib/dashboard-locale';

export function LocalizedCopy({ message, values }: {
  message: string;
  values?: Record<string, string | number>;
}) {
  const { t } = useDashboardLocale();
  return t(message, values);
}
