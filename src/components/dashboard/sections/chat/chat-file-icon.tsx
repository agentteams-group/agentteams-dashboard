import { FileCode2, FileSpreadsheet, FileText } from 'lucide-react';

import type { ReactNode } from 'react';

export function ChatFileIcon({ name, children }: { name: string; children: ReactNode }) {
  const ext = /\.([^.]+)$/.exec(name)?.[1].toUpperCase();
  const sheet = ext === 'XLSX' || ext === 'XLS' || ext === 'CSV';
  const markdown = ext === 'MD' || ext === 'MARKDOWN';
  if (!sheet && !markdown && ext !== 'TXT') return children;
  const Icon = sheet ? FileSpreadsheet : markdown ? FileCode2 : FileText;
  const tone = sheet ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : markdown ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300'
    : 'bg-slate-500/10 text-slate-600 dark:text-slate-300';
  return <span aria-hidden="true" className={'flex size-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg '+tone}>
    <Icon className="size-5" />
    <span className="text-[10px] font-semibold leading-none">{markdown ? 'MD' : ext}</span>
  </span>;
}
