import { notFound } from 'next/navigation';
import { QueryProvider } from '@/lib/query-provider';
import { TracingSection } from '@/components/dashboard/sections/tracing-section';
import { $t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export default function TracingDemoPage() {
  if (process.env.AGENTTEAMS_TRACING_DEMO !== 'true') notFound();
  return <QueryProvider><main className="mx-auto max-w-[1600px] p-5 md:p-8">
    <div className="mb-7 flex items-center justify-between border-b pb-5">
      <div><p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">AgentTeams / Observability</p><h1 className="mt-1 text-xl font-semibold">{$t('app.tracing-demo.page.TracingDemoPage.1')}</h1></div>
      <p className="max-w-60 text-right text-xs text-muted-foreground">{$t('app.tracing-demo.page.TracingDemoPage.2')}<br />{$t('app.tracing-demo.page.TracingDemoPage.3')}</p>
    </div>
    <TracingSection />
  </main></QueryProvider>;
}
