'use client';

import { NativeSelect } from '@/components/ui/native-select';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import type { McpServerConfig } from '@/lib/agentteams-api';
import { MCP_KIND_LABELS, type McpToolSchema, type McpVerification } from '@/lib/mcp-management';
import { mcpManagementApi } from '@/lib/mcp-management-api';
import { apiUrl } from '@/lib/api-base';
import { mcpSelectClass } from './mcp-connection-fields';
import { $t } from '@/lib/i18n';

function formatToolResult(value: unknown): string {
  if (value && typeof value === 'object' && 'content' in value && Array.isArray(value.content)) {
    return value.content.map((part: { type?: string; text?: string }) => {
      if (part.type !== 'text' || typeof part.text !== 'string') return JSON.stringify(part, null, 2);
      try { return JSON.stringify(JSON.parse(part.text), null, 2); } catch { return part.text; }
    }).join('\n\n');
  }
  return JSON.stringify(value, null, 2);
}

function ToolRunner({ server, tools }: { server: McpServerConfig; tools: McpToolSchema[] }) {
  const [selected, setSelected] = useState(tools[0]?.name ?? '');
  const [values, setValues] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<McpVerification>();
  const [error, setError] = useState('');
  const tool = tools.find((item) => item.name === selected) ?? tools[0];
  if (!tool) return <p className="py-6 text-sm text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.1')}</p>;
  async function run() {
    if (!tool) return;
    setError(''); setResult(undefined);
    const args: Record<string, unknown> = {};
    try {
      for (const [name, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
        const value = values[name] ?? (schema.default !== undefined ? String(schema.default) : '');
        if (!value.trim()) { if (tool.inputSchema.required?.includes(name)) throw new Error($t('components.dashboard.sections.mcps.mcp-detail-dialog.run.1', name)); continue; }
        if (schema.type === 'number' || schema.type === 'integer') { const number = Number(value); if (!Number.isFinite(number) || (schema.type === 'integer' && !Number.isInteger(number))) throw new Error($t('components.dashboard.sections.mcps.mcp-detail-dialog.run.2', name)); args[name] = number; }
        else if (schema.type === 'boolean') args[name] = value === 'true';
        else if (schema.type === 'object' || schema.type === 'array') { args[name] = JSON.parse(value); if ((schema.type === 'array') !== Array.isArray(args[name]) || (schema.type === 'object' && (args[name] === null || typeof args[name] !== 'object'))) throw new Error($t('components.dashboard.sections.mcps.mcp-detail-dialog.run.3', name)); }
        else args[name] = value;
      }
      setPending(true);
      setResult(await mcpManagementApi.call(server.name, tool.name, args));
    } catch (e) { setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-detail-dialog.run.4')); }
    finally { setPending(false); }
  }
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <div className="min-w-0 space-y-4"><div className="space-y-2"><Label htmlFor="mcp-tool-choice">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.2')}</Label><NativeSelect id="mcp-tool-choice" className={mcpSelectClass} value={tool.name} onChange={(e) => { setSelected(e.target.value); setValues({}); setResult(undefined); setError(''); }}>{tools.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}</NativeSelect><p className="text-xs leading-5 text-muted-foreground">{tool.description}</p></div>
      {Object.entries(tool.inputSchema.properties ?? {}).map(([name, schema]) => <div key={name} className="space-y-2"><Label htmlFor={`mcp-arg-${name}`}>{name}{tool.inputSchema.required?.includes(name) && <span className="ml-1 text-muted-foreground">*</span>}<span className="ml-2 font-normal text-muted-foreground">{schema.type}</span></Label>
        {schema.type === 'object' || schema.type === 'array' ? <Textarea id={`mcp-arg-${name}`} className="font-mono text-xs" value={values[name] ?? (schema.default === undefined ? '' : JSON.stringify(schema.default))} onChange={(e) => setValues({ ...values, [name]: e.target.value })} placeholder={schema.type === 'object' ? '{}' : '[]'} /> : schema.type === 'boolean' || schema.enum ? <NativeSelect id={`mcp-arg-${name}`} className={mcpSelectClass} value={values[name] ?? (schema.default === undefined ? '' : String(schema.default))} onChange={(e) => setValues({ ...values, [name]: e.target.value })}><option value="">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.3')}</option>{(schema.enum ?? [true, false]).map((v) => <option key={String(v)} value={String(v)}>{String(v)}</option>)}</NativeSelect> : <Input id={`mcp-arg-${name}`} type={schema.type === 'number' || schema.type === 'integer' ? 'number' : 'text'} value={values[name] ?? (schema.default === undefined ? '' : String(schema.default))} onChange={(e) => setValues({ ...values, [name]: e.target.value })} />}
        {schema.description && <p className="text-xs text-muted-foreground">{schema.description}</p>}
      </div>)}
      <div className="space-y-2 pt-1"><Button type="button" disabled={pending} onClick={() => void run()}>{pending ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.4') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.5')}</Button><p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.6')}</p></div>
    </div>
    <div className="min-w-0 rounded-lg border bg-muted/15 p-4"><p className="mb-3 text-xs font-medium text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.7')}</p>{pending ? <div role="status" className="space-y-3"><div className="h-3 w-3/4 animate-pulse rounded bg-muted" /><div className="h-3 w-1/2 animate-pulse rounded bg-muted" /></div> : result ? <><p className={`mb-3 text-xs ${result.success ? 'text-emerald-600' : 'text-destructive'}`}>{result.message}</p><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all font-mono text-xs leading-6">{formatToolResult(result.result)}</pre></> : <p className="text-sm leading-6 text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.ToolRunner.8')}</p>}{error && <p role="alert" className="text-sm leading-6 text-destructive">{error}</p>}</div>
  </div>;
}

function AgentAccess({ server, onChanged }: { server: McpServerConfig; onChanged: () => void }) {
  const { data: workers = [], isLoading, error: loadError } = useWorkers();
  const [selected, setSelected] = useState(server.authorizedWorkers ?? []);
  const [saved, setSaved] = useState(server.authorizedWorkers ?? []);
  const [pendingRemovalWorkers, setPendingRemovalWorkers] = useState(server.pendingRemovalWorkers ?? []);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Record<string, { success: boolean; message: string }>>({});
  const [probing, setProbing] = useState<string>();
  const dirty = [...selected].sort().join() !== [...saved].sort().join();
  async function save() {
    setPending(true); setError('');
    try { const result = await mcpManagementApi.authorize(server.name, selected); setSaved(result.authorizedWorkers); setSelected(result.authorizedWorkers); setPendingRemovalWorkers(result.pendingRemovalWorkers ?? []); setResults(Object.fromEntries(result.results.map((r) => [r.name, r]))); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-detail-dialog.save.1')); }
    finally { setPending(false); }
  }
  async function probe(name: string) {
    setProbing(name);
    try {
      const send = async () => {
        const response = await fetch(apiUrl(`/api/agentteams/workers/${encodeURIComponent(name)}/gateway-probe`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'mcp', server: server.name }) });
        return { response, body: await response.json() };
      };
      let { response: res, body } = await send();
      for (const delay of [2000, 4000, 6000]) {
        if (body.success || !/HTTP (401|403|404|503)/.test(body.message ?? '')) break;
        setResults((r) => ({ ...r, [name]: { success: false, message: $t('components.dashboard.sections.mcps.mcp-detail-dialog.probe.1') } }));
        await new Promise((resolve) => setTimeout(resolve, delay));
        ({ response: res, body } = await send());
      }
      setResults((r) => ({ ...r, [name]: { success: res.ok && body.success === true, message: res.ok && body.success === true ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.probe.2') : res.status === 404 || res.status === 405 ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.probe.3') : body.message || body.error || `HTTP ${res.status}` } }));
    } catch { setResults((r) => ({ ...r, [name]: { success: false, message: $t('components.dashboard.sections.mcps.mcp-detail-dialog.probe.4') } })); }
    finally { setProbing(undefined); }
  }
  const filtered = workers.filter((w) => `${w.name} ${w.team ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.1')}</p><p className="mt-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.2')}</p></div><Button size="sm" disabled={pending || (!dirty && !pendingRemovalWorkers.length) || server.gatewayState !== 'ready'} onClick={() => void save()}>{pending ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.3') : !dirty && pendingRemovalWorkers.length ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.4') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.6', dirty ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.5', selected.length) : '')}</Button></div>
    {pendingRemovalWorkers.length > 0 && <p role="status" className="text-xs leading-5 text-amber-700">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.7', pendingRemovalWorkers.length)}</p>}
    <Input aria-label={$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.8')} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.9')} />
    <div className="divide-y rounded-lg border">{isLoading ? <p className="p-4 text-sm text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.10')}</p> : loadError ? <p role="alert" className="p-4 text-sm text-destructive">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.11')}</p> : !filtered.length ? <p className="p-4 text-sm text-muted-foreground">{workers.length ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.12') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.13')}</p> : filtered.map((w) => <div key={w.name} className="px-4 py-3"><div className="flex items-center justify-between gap-3"><label className="flex min-w-0 cursor-pointer items-center gap-3"><input type="checkbox" disabled={pending} checked={selected.includes(w.name)} onChange={(e) => setSelected(e.target.checked ? [...selected, w.name] : selected.filter((n) => n !== w.name))} /><span className="min-w-0"><span className="block truncate text-sm font-medium">{w.name}</span><span className="mt-0.5 block text-xs text-muted-foreground">{w.role === 'leader' ? 'Leader' : 'Worker'}{w.team ? ` · ${w.team}` : ''}</span></span></label><div className="flex shrink-0 items-center gap-2"><span className="text-xs text-muted-foreground">{saved.includes(w.name) ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.14') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.15')}</span>{saved.includes(w.name) && <Button variant="outline" size="sm" disabled={Boolean(probing) || dirty || server.transport === 'sse'} onClick={() => void probe(w.name)}>{probing === w.name ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.16') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.17')}</Button>}</div></div>{results[w.name] && <p className={`ml-7 mt-2 text-xs leading-5 ${results[w.name].success ? 'text-emerald-600' : 'text-destructive'}`}>{results[w.name].message}</p>}</div>)}</div>
    {server.transport === 'sse' && <p className="text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.AgentAccess.18')}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}

export function McpDetailDialog({ server, onClose, onEdit, onChanged }: { server: McpServerConfig; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const [verification, setVerification] = useState(server.verification);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  async function verify() {
    setPending(true); setError('');
    try { setVerification(await mcpManagementApi.verify(server.name)); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : $t('components.dashboard.sections.mcps.mcp-detail-dialog.verify.1')); }
    finally { setPending(false); }
  }
  const c = server.connection!;
  return <Dialog open onOpenChange={(value) => { if (!value) onClose(); }}><DialogContent className="gap-0 p-0 sm:max-w-4xl"><DialogHeader className="px-6 pb-5 pt-6"><div className="flex items-center gap-3"><DialogTitle>{server.name}</DialogTitle><Badge variant="secondary">{MCP_KIND_LABELS[c.kind]}</Badge></div><DialogDescription>{server.description || $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.1')}</DialogDescription></DialogHeader>
    <Tabs defaultValue="tools" className="gap-0"><div className="flex items-center justify-between gap-3 border-y bg-muted/15 px-6 py-2"><TabsList><TabsTrigger value="tools">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.2', verification?.tools ? ` · ${verification.tools.length}` : '')}</TabsTrigger><TabsTrigger value="connection">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.3')}</TabsTrigger><TabsTrigger value="agents">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.4')}</TabsTrigger></TabsList></div>
      <div className="max-h-[65dvh] min-h-80 overflow-y-auto px-6 py-5">
        <TabsContent value="tools" className="m-0 space-y-5"><div className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-muted/30 p-4"><div><p className="text-sm font-medium">{verification?.success ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.5') : verification ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.6') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.7')}</p><p className={`mt-1 text-xs leading-5 ${verification && !verification.success ? 'text-destructive' : 'text-muted-foreground'}`}>{verification?.message || $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.8')}</p>{verification?.checkedAt && <p className="mt-1 text-xs text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.9', new Date(verification.checkedAt).toLocaleString())}</p>}</div><Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void verify()}>{pending ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.10') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.11')}</Button></div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<ToolRunner key={verification?.checkedAt ?? 'initial'} server={server} tools={verification?.tools ?? []} /></TabsContent>
        <TabsContent value="connection" className="m-0 space-y-5"><div className="flex items-center justify-between"><p className="text-sm font-medium">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.12')}</p><Button variant="outline" size="sm" onClick={onEdit}>{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.13')}</Button></div><dl className="divide-y rounded-lg border text-sm">{[
          [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.14'), server.gatewayState === 'ready' ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.15') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.16')], [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.17'), c.kind === 'database' ? `${c.database?.host}:${c.database?.port}/${c.database?.dbname}` : c.backendUrl], [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.18'), server.transport === 'sse' ? 'SSE' : 'Streamable HTTP'], [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.19'), c.auth.type === 'none' ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.20') : c.auth.type === 'bearer' ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.21') : c.auth.type === 'basic' ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.22') : $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.32', c.auth.in, c.auth.name)], [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.23'), c.headers.map((p) => `${p.name}: ${p.secret ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.24') : p.value}`).join('\n') || $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.25')], [$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.26'), c.query.map((p) => `${p.name}: ${p.secret ? $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.27') : p.value}`).join('\n') || $t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.28')],
        ].map(([label, value]) => <div key={label} className="grid gap-2 px-4 py-3 sm:grid-cols-[120px_minmax(0,1fr)]"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-all text-sm">{value}</dd></div>)}</dl>
          <div className="space-y-2"><Label>{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.29')}</Label><div className="flex items-start gap-2 rounded-lg border bg-muted/20 p-3"><code className="min-w-0 flex-1 break-all text-xs leading-6">{server.url}</code><Button variant="ghost" size="icon" aria-label={$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.30')} onClick={async () => { await navigator.clipboard.writeText(server.url); setCopied(true); }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}</Button></div><p className="text-xs leading-5 text-muted-foreground">{$t('components.dashboard.sections.mcps.mcp-detail-dialog.McpDetailDialog.31')}</p></div>
        </TabsContent>
        <TabsContent value="agents" className="m-0"><AgentAccess server={server} onChanged={onChanged} /></TabsContent>
      </div>
    </Tabs>
  </DialogContent></Dialog>;
}
