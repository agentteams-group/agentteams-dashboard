'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Check, Database, Globe, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { McpServerConfig } from '@/lib/agentteams-api';
import { emptyMcpConnection, MCP_KIND_LABELS, validateMcpInput, type McpKind, type McpVerification } from '@/lib/mcp-management';
import { mcpManagementApi } from '@/lib/mcp-management-api';
import { McpConnectionFields, McpRestToolsEditor } from './mcp-connection-fields';
import { $t } from '@/lib/i18n';

const choices = [
  { kind: 'proxy' as const, icon: Globe, get description() { return $t('components.dashboard.sections.mcps.mcp-setup-dialog.choices.1'); } },
  { kind: 'rest' as const, icon: Workflow, get description() { return $t('components.dashboard.sections.mcps.mcp-setup-dialog.choices.2'); } },
  { kind: 'database' as const, icon: Database, get description() { return $t('components.dashboard.sections.mcps.mcp-setup-dialog.choices.3'); } },
];

export function McpSetupDialog({ open, onOpenChange, server, onSaved }: { open: boolean; onOpenChange: (_open: boolean) => void; server?: McpServerConfig; onSaved: (_server: McpServerConfig) => void }) {
  const [step, setStep] = useState(server ? 1 : 0);
  const [name, setName] = useState(server?.name ?? '');
  const [description, setDescription] = useState(server?.description ?? '');
  const [connection, setConnection] = useState(server?.connection ?? emptyMcpConnection());
  const [busy, setBusy] = useState(false);
  const [gateway, setGateway] = useState<string>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<McpServerConfig>();
  const [verification, setVerification] = useState<McpVerification>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    mcpManagementApi.capabilities().then((result) => { if (active) setGateway(result.gateway); }).catch((e) => { if (active) setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.1')); });
    return () => { active = false; };
  }, [open]);

  async function saveAndVerify() {
    const input = { name, description, connection };
    const validation = validateMcpInput(input);
    if (validation) { setError(validation); return; }
    setError(''); setBusy(true); setVerification(undefined); setStep(2);
    try {
      const record = await mcpManagementApi.save(input);
      setSaved(record);
      let result = await mcpManagementApi.verify(record.name);
      for (const delay of [2000, 4000, 8000, 12000]) {
        if (result.success || !/HTTP (401|403|404|405|503)/.test(result.message)) break;
        setVerification({ ...result, message: $t('components.dashboard.sections.mcps.mcp-setup-dialog.saveAndVerify.1') });
        await new Promise((resolve) => setTimeout(resolve, delay));
        result = await mcpManagementApi.verify(record.name);
      }
      setVerification(result);
    } catch (e) { setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-setup-dialog.saveAndVerify.2')); }
    finally { setBusy(false); }
  }
  async function retry() {
    if (!saved) { setStep(1); return; }
    setBusy(true); setError('');
    try { setVerification(await mcpManagementApi.verify(saved.name)); }
    catch (e) { setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-setup-dialog.retry.1')); }
    finally { setBusy(false); }
  }
  function choose(kind: McpKind) {
    setConnection({ ...emptyMcpConnection(), kind, ...(kind === 'database' ? { database: { type: 'MYSQL', host: '', port: 3306, username: '', password: '', dbname: '' } } : {}) });
    setError('');
  }
  return <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }}><DialogContent className="gap-0 p-0 sm:max-w-3xl">
    <DialogHeader className="px-6 pb-5 pt-6"><DialogTitle>{server ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.2', server.name) : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.3')}</DialogTitle><DialogDescription>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.4')}</DialogDescription></DialogHeader>
    <ol aria-label={$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.5')} className="grid grid-cols-3 border-y bg-muted/25 px-6 py-3">
      {[$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.6'), $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.7'), $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.8')].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined} className={`flex items-center gap-2 text-xs ${step === index ? 'font-medium text-foreground' : 'text-muted-foreground'}`}><span className={`flex size-6 shrink-0 items-center justify-center rounded-full ${step >= index ? 'bg-foreground text-background' : 'border bg-background'}`}>{step > index ? <Check className="size-3.5" /> : index + 1}</span>{label}</li>)}
    </ol>
    <div className="max-h-[60dvh] overflow-y-auto px-6 py-6">
      {step === 0 && <div className="space-y-3"><p className="pb-1 text-sm text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.9')}</p>{choices.map(({ kind, icon: Icon, description: text }) => <button key={kind} type="button" aria-pressed={connection.kind === kind} onClick={() => choose(kind)} className={`flex w-full items-center gap-4 rounded-xl border p-4 text-left transition-colors ${connection.kind === kind ? 'border-foreground bg-muted/40 ring-1 ring-foreground' : 'hover:border-muted-foreground/50 hover:bg-muted/20'}`}><span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-5 text-muted-foreground" /></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{MCP_KIND_LABELS[kind]}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{text}</span></span><span className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${connection.kind === kind ? 'border-foreground bg-foreground' : ''}`}>{connection.kind === kind && <Check className="size-3 text-background" />}</span></button>)}<p className="pt-2 text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.10')}</p></div>}
      {step === 1 && <div className="space-y-5">
        <div className="flex items-center gap-2"><span className="rounded bg-muted px-2 py-1 text-xs font-medium">{MCP_KIND_LABELS[connection.kind]}</span>{!server && <button type="button" className="text-xs text-muted-foreground underline underline-offset-4" onClick={() => setStep(0)}>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.11')}</button>}</div>
        <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor="managed-mcp-name">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.12')}</Label><Input id="managed-mcp-name" value={name} disabled={Boolean(server || saved)} placeholder={$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.13')} onChange={(e) => setName(e.target.value)} /><p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.14')}</p></div><div className="space-y-2"><Label htmlFor="managed-mcp-description">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.15')}<span className="font-normal text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.16')}</span></Label><Input id="managed-mcp-description" value={description} placeholder={$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.17')} onChange={(e) => setDescription(e.target.value)} /></div></div>
        <McpConnectionFields value={connection} onChange={setConnection} />
        {connection.kind === 'rest' && <McpRestToolsEditor value={connection} onChange={setConnection} />}
      </div>}
      {step === 2 && <div className="space-y-5">
        <div className="flex items-start gap-3"><div className={`flex size-10 shrink-0 items-center justify-center rounded-full ${verification?.success ? 'bg-emerald-500/10 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>{verification?.success ? <Check className="size-5" /> : <Workflow className="size-5" />}</div><div><p className="font-medium">{busy ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.18') : verification?.success ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.19') : saved ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.20') : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.21')}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">{busy ? verification?.message || $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.22') : verification?.message || $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.23')}</p></div></div>
        <div className="divide-y rounded-lg border text-sm"><div className="flex items-center justify-between gap-4 px-4 py-3"><span className="text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.24')}</span><span>{MCP_KIND_LABELS[connection.kind]}</span></div><div className="px-4 py-3"><span className="text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.25')}</span><p className="mt-2 break-all font-mono text-xs">{saved?.url || (gateway ? `${gateway}/mcp-servers/${name}` : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.26'))}</p></div><div className="flex items-center justify-between gap-4 px-4 py-3"><span className="text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.27')}</span><span>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.28')}</span></div></div>
        {verification?.tools && <div className="space-y-2"><p className="text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.29', verification.tools.length)}</p><div className="flex flex-wrap gap-2">{verification.tools.slice(0, 8).map((tool) => <span key={tool.name} className="rounded-md border px-2.5 py-1.5 font-mono text-xs">{tool.name}</span>)}{verification.tools.length > 8 && <span className="py-1.5 text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.30')}</span>}</div></div>}
        {!busy && saved && !verification?.success && <p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.31')}</p>}
      </div>}
      {error && <p role="alert" className="mt-4 rounded-lg bg-destructive/5 px-3 py-2 text-sm leading-6 text-destructive">{error}</p>}
    </div>
    <DialogFooter className="flex-row items-center justify-between border-t bg-muted/10 px-6 py-4 sm:justify-between"><Button type="button" variant="ghost" disabled={busy} onClick={() => step === 0 ? onOpenChange(false) : setStep(step - 1)}>{step === 0 ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.32') : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.33')}</Button><div className="flex gap-2">
      {step === 0 && <Button type="button" onClick={() => { setError(''); setStep(1); }}>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.34')}<ArrowRight className="ml-2 size-3.5" /></Button>}
      {step === 1 && <Button type="button" disabled={busy || !gateway} onClick={() => void saveAndVerify()}>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.35')}</Button>}
      {step === 2 && <>{!verification?.success && <Button type="button" variant="outline" disabled={busy} onClick={() => void retry()}>{$t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.36')}</Button>}<Button type="button" disabled={busy || !saved} onClick={() => { if (saved) onSaved({ ...saved, verification }); onOpenChange(false); }}>{verification?.success ? $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.37') : $t('components.dashboard.sections.mcps.mcp-setup-dialog.McpSetupDialog.38')}</Button></>}
    </div></DialogFooter>
  </DialogContent></Dialog>;
}
