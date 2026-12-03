'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Play, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCreateMcpServer, useUpdateMcpServer, useTestMcpServer } from '@/hooks/use-agentteams-mcps';
import { InfoTip } from '@/components/dashboard/info-tip';
import { $t } from '@/lib/i18n';

interface McpServerFormValues {
  name: string;
  url: string;
  transport: 'sse' | 'streaminghttp';
  type?: string;
  timeout?: number;
  headers?: Record<string, string>;
  description?: string;
}

const TRANSPORT_OPTIONS: { value: 'sse' | 'streaminghttp'; label: string }[] = [
  { value: 'sse', label: 'SSE' },
  { value: 'streaminghttp', get label() { return $t('components.dashboard.sections.mcps.mcp-server-dialog.TRANSPORT_OPTIONS.1'); } },
];

const TYPE_OPTIONS = [
  { value: 'streamable-http-proxy', get label() { return $t('components.dashboard.sections.mcps.mcp-server-dialog.TYPE_OPTIONS.1'); } },
  { value: 'sse-proxy', get label() { return $t('components.dashboard.sections.mcps.mcp-server-dialog.TYPE_OPTIONS.2'); } },
  { value: 'rest-to-mcp', label: 'REST to MCP' },
];

export function McpServerDialog({
  open: dialogOpen,
  onOpenChange,
  server,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (_open: boolean) => void;
  server?: McpServerFormValues & { name: string };
  onSuccess?: () => void;
}) {
  const isEdit = !!server;
  const { register, handleSubmit, reset, setValue, getValues, formState: { errors } } = useForm<McpServerFormValues>({
    defaultValues: server || { name: '', url: '', transport: 'sse' },
  });
  const createMutation = useCreateMcpServer();
  const updateMutation = useUpdateMcpServer();
  const testMutation = useTestMcpServer();

  const [headerKeys, setHeaderKeys] = useState<string[]>(server?.headers ? Object.keys(server.headers) : []);
  const [headerValues, setHeaderValues] = useState<Record<string, string>>(server?.headers || {});
  const [testResult, setTestResult] = useState<{ success: boolean; message: string; latencyMs?: number; statusCode?: number } | null>(null);

  const handleClose = () => {
    reset({ name: '', url: '', transport: 'sse' });
    setHeaderKeys([]);
    setHeaderValues({});
    setTestResult(null);
    onOpenChange(false);
  };

  const onSubmit = async (data: McpServerFormValues) => {
    const headers = headerKeys.length > 0
      ? Object.fromEntries(headerKeys.filter((k) => k.trim()).map((k) => [k.trim(), headerValues[k] || '']))
      : undefined;

    const payload = { ...data, headers };

    if (isEdit) {
      await updateMutation.mutateAsync({
        name: data.name,
        data: { url: data.url, transport: data.transport, type: data.type, timeout: data.timeout, headers, description: data.description },
      });
    } else {
      await createMutation.mutateAsync(payload);
    }
    onSuccess?.();
    handleClose();
  };

  const handleTest = async () => {
    setTestResult(null);
    const url = (document.getElementById('url') as HTMLInputElement)?.value || '';
    const transport = getValues('transport');
    if (!url.startsWith('http')) {
      setTestResult({ success: false, message: $t('components.dashboard.sections.mcps.mcp-server-dialog.handleTest.1') });
      return;
    }
    // The test must carry the form's own auth headers and timeout, otherwise a
    // registered MCP that requires Authorization fails here while the list
    // page (which passes both) succeeds.
    const headers = Object.fromEntries(
      headerKeys.filter((k) => k.trim()).map((k) => [k.trim(), headerValues[k] || ''])
    );
    const timeoutValue = Number((document.getElementById('timeout') as HTMLInputElement)?.value);
    try {
      const result = await testMutation.mutateAsync({
        url,
        transport,
        timeout: Number.isFinite(timeoutValue) && timeoutValue > 0 ? timeoutValue : 8000,
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
      });
      setTestResult(result);
    } catch (err: unknown) {
      setTestResult({ success: false, message: err instanceof Error ? err.message : $t('components.dashboard.sections.mcps.mcp-server-dialog.handleTest.2') });
    }
  };

  const addHeaderRow = () => {
    setHeaderKeys([...headerKeys, '']);
  };

  const removeHeaderRow = (index: number) => {
    const key = headerKeys[index];
    const nextKeys = headerKeys.filter((_, i) => i !== index);
    const nextValues = { ...headerValues };
    if (key) delete nextValues[key];
    setHeaderKeys(nextKeys);
    setHeaderValues(nextValues);
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg max-w-[95vw] overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1">
            {isEdit ? $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.1') : $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.2')}
            <InfoTip label={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.3')}>
              <span className="block">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.4')}</span>
              <span className="mt-1 block">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.5')}</span>
              <span className="mt-1 block">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.6')}</span>
            </InfoTip>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {isEdit ? (
            <div className="space-y-2">
              <Label htmlFor="name">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.7')}</Label>
              <Input id="name" {...register('name', { required: $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.8') })} disabled />
              {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="name">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.9')}<span className="text-destructive">*</span></Label>
              <Input
                id="name"
                {...register('name', {
                  required: $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.10'),
                  pattern: {
                    value: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
                    message: $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.11'),
                  },
                })}
                placeholder="my-mcp-server"
              />
              {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="type">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.12')}</Label>
              <Select
                defaultValue={server?.type || ''}
                onValueChange={(v) => {
                  setValue('type', v);
                }}
              >
                <SelectTrigger id="type" className="w-full min-w-0">
                  <SelectValue placeholder={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.13')} />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input type="hidden" {...register('type')} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="timeout">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.14')}</Label>
              <Input
                id="timeout"
                type="number"
                {...register('timeout', { valueAsNumber: true })}
                placeholder="5000"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="url">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.15')}<span className="text-destructive">*</span></Label>
            <div className="flex gap-2">
              <Input
                id="url"
                {...register('url', {
                  required: $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.16'),
                  pattern: {
                    value: /^https?:\/\/.+/,
                    message: $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.17'),
                  },
                })}
                placeholder="https://example.com/mcp"
                className="flex-1"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleTest}
                disabled={testMutation.isPending}
              >
                {testMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 mr-1" />
                )}
                {$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.18')}
              </Button>
            </div>
            {errors.url && <p className="text-sm text-destructive">{errors.url.message}</p>}
            {testResult && (
              <div className={`flex items-center gap-2 text-xs p-2 rounded ${testResult.success ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}`}>
                {testResult.success ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                <span>{testResult.message}</span>
                {testResult.latencyMs != null && <span className="text-muted-foreground">({testResult.latencyMs}ms)</span>}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label htmlFor="transport">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.19')}<span className="text-destructive">*</span></Label>
              <InfoTip label={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.20')}>{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.21')}</InfoTip>
            </div>
            <Select
              defaultValue={server?.transport || 'sse'}
              onValueChange={(v) => {
                setValue('transport', v as McpServerFormValues['transport']);
              }}
            >
              <SelectTrigger id="transport" className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TRANSPORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input type="hidden" id="transport-value" {...register('transport', { required: true })} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label>{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.22')}</Label>
                <InfoTip label={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.23')}>{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.24')}</InfoTip>
              </div>
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={addHeaderRow}>
                {$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.25')}
              </Button>
            </div>
            {headerKeys.map((key, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <Input
                  placeholder={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.26')}
                  value={key}
                  onChange={(e) => {
                    const nextKeys = [...headerKeys];
                    const oldKey = nextKeys[idx];
                    nextKeys[idx] = e.target.value;
                    setHeaderKeys(nextKeys);
                    if (oldKey) {
                      const nextValues = { ...headerValues };
                      nextValues[e.target.value] = nextValues[oldKey] || '';
                      delete nextValues[oldKey];
                      setHeaderValues(nextValues);
                    }
                  }}
                  className="flex-1"
                />
                <Input
                  placeholder={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.27')}
                  value={headerValues[key] || ''}
                  onChange={(e) => {
                    setHeaderValues({ ...headerValues, [key]: e.target.value });
                  }}
                  className="flex-1"
                />
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-destructive" onClick={() => removeHeaderRow(idx)}>
                  {$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.28')}
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">{$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.29')}</Label>
            <Textarea
              id="description"
              {...register('description')}
              placeholder={$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.30')}
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              {$t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.31')}
            </Button>
            <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending ? $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.32') : $t('components.dashboard.sections.mcps.mcp-server-dialog.McpServerDialog.33')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
