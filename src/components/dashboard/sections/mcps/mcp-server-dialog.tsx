'use client';

import { tr } from '@/lib/tr';
import { useDashboardLocale } from '@/lib/dashboard-locale';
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
  { value: 'streaminghttp', get label() { return tr('Streamable HTTP (推荐)'); } },
];

const TYPE_OPTIONS = [
  { value: 'streamable-http-proxy', get label() { return tr('Streamable HTTP 代理'); } },
  { value: 'sse-proxy', get label() { return tr('SSE 代理'); } },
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
  const { t: translate } = useDashboardLocale();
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
      setTestResult({ success: false, message: tr('请输入有效的 HTTP(S) URL 后再测试') });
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
      setTestResult({ success: false, message: err instanceof Error ? err.message : tr('测试请求失败') });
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
            {isEdit ? translate('编辑 MCP 服务器') : translate('添加 MCP 服务器')}
            <InfoTip label={translate('MCP 目录配置说明')}>
              <span className="block">{translate('仅保存目录配置。地址更新后，已有 Worker 保持原地址，请逐个重新分配。')}</span>
              <span className="mt-1 block">{translate('Headers 仅保存在登记中，不会自动注入 Worker。此处测试按登记的 Headers 直连配置地址，只验证登记地址可达。')}</span>
              <span className="mt-1 block">{translate('登记或测试成功不代表 Worker 已获网关授权；请在 Worker 编辑页运行「已保存配置的网关验证」。')}</span>
            </InfoTip>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          {isEdit ? (
            <div className="space-y-2">
              <Label htmlFor="name">{translate('服务器名称')}</Label>
              <Input id="name" {...register('name', { required: tr('请输入服务器名称') })} disabled />
              {errors.name && <p className="text-sm text-destructive">{translate(String(errors.name.message))}</p>}
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="name">{translate('服务器名称')} <span className="text-destructive">*</span></Label>
              <Input
                id="name"
                {...register('name', {
                  required: tr('请输入服务器名称'),
                  pattern: {
                    value: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
                    message: tr('仅允许字母、数字、点、下划线、连字符'),
                  },
                })}
                placeholder="my-mcp-server"
              />
              {errors.name && <p className="text-sm text-destructive">{translate(String(errors.name.message))}</p>}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="type">{translate('服务器类型')}</Label>
              <Select
                defaultValue={server?.type || ''}
                onValueChange={(v) => {
                  setValue('type', v);
                }}
              >
                <SelectTrigger id="type" className="w-full min-w-0">
                  <SelectValue placeholder={translate('选择类型')} />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {translate(opt.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input type="hidden" {...register('type')} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="timeout">{translate('超时 (ms)')}</Label>
              <Input
                id="timeout"
                type="number"
                {...register('timeout', { valueAsNumber: true })}
                placeholder="5000"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="url">{translate('服务端点 URL')} <span className="text-destructive">*</span></Label>
            <div className="flex gap-2">
              <Input
                id="url"
                {...register('url', {
                  required: tr('请输入服务端点 URL'),
                  pattern: {
                    value: /^https?:\/\/.+/,
                    message: tr('须为有效的 HTTP(S) 地址'),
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
                {translate('测试')}
              </Button>
            </div>
            {errors.url && <p className="text-sm text-destructive">{translate(String(errors.url.message))}</p>}
            {testResult && (
              <div className={`flex items-center gap-2 text-xs p-2 rounded ${testResult.success ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}`}>
                {testResult.success ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />}
                <span>{translate(testResult.message)}</span>
                {testResult.latencyMs != null && <span className="text-muted-foreground">({testResult.latencyMs}ms)</span>}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <Label htmlFor="transport">{translate('传输方式')} <span className="text-destructive">*</span></Label>
              <InfoTip label={translate('传输方式说明')}>{translate('Streamable HTTP 为 MCP 协议推荐传输方式，支持多客户端连接。')}</InfoTip>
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
                    {translate(opt.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <input type="hidden" id="transport-value" {...register('transport', { required: true })} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Label>{translate('自定义请求头')}</Label>
                <InfoTip label={translate('自定义请求头说明')}>{translate('如 Authorization 或 X-API-Key，用于认证和自定义路由。Headers 仅保存在登记中，不会自动注入 Worker。')}</InfoTip>
              </div>
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={addHeaderRow}>
                {translate('添加')}
              </Button>
            </div>
            {headerKeys.map((key, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <Input
                  placeholder={translate('Header 名称')}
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
                  placeholder={translate('值')}
                  value={headerValues[key] || ''}
                  onChange={(e) => {
                    setHeaderValues({ ...headerValues, [key]: e.target.value });
                  }}
                  className="flex-1"
                />
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-destructive" onClick={() => removeHeaderRow(idx)}>
                  {translate('移除')}
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">{translate('描述（可选）')}</Label>
            <Textarea
              id="description"
              {...register('description')}
              placeholder={translate('MCP 服务器用途描述...')}
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              {translate('取消')}
            </Button>
            <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending ? translate('保存中...') : translate('保存')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
