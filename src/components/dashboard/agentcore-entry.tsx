'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Cloud, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isDesktopHover } from '@/lib/desktop-interactions';

const productUrl = 'https://www.aliyun.com/product/agentcore';
const comparison: { title: string; openSource: boolean; rows: { label: string; detail?: string }[] }[] = [
  {
    title: '共同能力',
    openSource: true,
    rows: [
      { label: '资产管理' },
      { label: '团队管理' },
      { label: '任务看板' },
      { label: '运行观测' },
    ],
  },
  {
    title: '企业级能力',
    openSource: false,
    rows: [
      { label: '企业账号登录与通讯录同步', detail: '支持钉钉、飞书扫码登录与通讯录同步，以及 SAML 单点登录和 SCIM 用户同步。' },
      { label: 'Agent 入站鉴权与 MCP 工具级授权' },
      { label: 'Session 管理与自动弹性', detail: '支持多实例会话路由、单实例 Session 容量、空闲超时回收，以及按 Session 容量自动扩缩容。' },
      { label: '云端托管与企业 VPC 接入' },
      { label: '远程纳管 Agent（保留原运行环境）' },
      { label: '高代码 Agent 自定义镜像托管' },
      { label: '生产版本发布与 Endpoint 管理' },
    ],
  },
];

const supportedStatus = <span className="inline-flex items-center gap-1 font-medium text-emerald-800 dark:text-emerald-300"><Check className="size-3.5 shrink-0" aria-hidden="true" />支持</span>;
const unsupportedStatus = <span className="inline-flex items-center gap-1 text-muted-foreground"><Minus className="size-3.5 shrink-0" aria-hidden="true" />不支持</span>;

export function AgentCoreEntry() {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const entryRef = useRef<HTMLDivElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const entry = entryRef.current;
    const panel = panelRef.current;
    if (!open || !entry || !panel) return;

    const positionPanel = () => {
      const { left, right, bottom } = entry.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const panelWidth = panel.offsetWidth;
      panel.style.left = `${Math.max(12, Math.min(right, viewportWidth - 12) - panelWidth) - left}px`;
      panel.style.maxHeight = `${Math.max(0, window.innerHeight - bottom - 20)}px`;
    };
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !entry.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      if (panel.contains(document.activeElement)) linkRef.current?.focus();
      setOpen(false);
    };

    positionPanel();
    window.addEventListener('resize', positionPanel);
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('resize', positionPanel);
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div
      ref={entryRef}
      className="relative"
      onPointerEnter={(event) => { if (isDesktopHover(event)) setOpen(true); }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !event.currentTarget.querySelector(':focus-visible')) setOpen(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(':hover')) setOpen(false);
      }}
    >
      <Button asChild variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-muted-foreground sm:min-w-9">
        <a
          ref={linkRef}
          href={productUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="AgentCore 商业版（新窗口打开）"
          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setOpen(true); }}
        >
          <Cloud className="size-4" aria-hidden="true" />
          <span className="hidden xl:inline">AgentCore 商业版</span>
          <ArrowUpRight className="hidden size-3.5 xl:block" aria-hidden="true" />
        </a>
      </Button>
      <div ref={panelRef} hidden={!open} className="absolute top-full z-50 w-[min(40rem,calc(100vw-1.5rem))] pt-2">
        <section
          aria-labelledby={headingId}
          className="max-h-[inherit] overflow-y-auto rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg sm:p-5"
        >
          <h2 id={headingId} className="text-xl font-semibold">开源版与商业版能力对比</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            AgentCore 是 AgentTeams 的商业化版本，提供企业账号接入、细粒度权限管控、Agent 云端托管与自动扩缩容等企业级能力。
          </p>
          <div className="mt-4 overflow-hidden rounded-lg border">
            {/* Keep the header preview compact inside the workspace's global table styles. */}
            <table className="w-full table-fixed text-sm [&_td]:py-1.5! [&_th]:bg-transparent! [&_th]:py-1.5!">
              <thead className="bg-muted/60">
                <tr>
                  <th scope="col" className="w-[46%] px-2 text-left sm:px-3">功能</th>
                  <th scope="col" className="px-2 text-left">AgentTeams 开源版</th>
                  <th scope="col" className="px-2 text-left">AgentCore 商业版</th>
                </tr>
              </thead>
              {comparison.map(({ title, openSource, rows }) => (
                <tbody key={title}>
                  <tr className="bg-[color-mix(in_srgb,var(--action-primary)_20%,var(--popover))]">
                    <th scope="rowgroup" colSpan={3} className="px-2 text-left sm:px-3">{title}</th>
                  </tr>
                  {rows.map(({ label, detail }) => (
                    <tr key={label} className="border-t">
                      <th scope="row" className="px-2 text-left font-medium sm:px-3">
                        {detail ? (
                          <details className="group">
                            <summary className="block cursor-pointer [&::marker]:content-none">
                              {label}<ChevronDown className="ml-1 inline size-3 align-middle group-open:rotate-180" aria-hidden="true" />
                            </summary>
                            <p className="mt-1 text-xs font-normal leading-relaxed text-muted-foreground">{detail}</p>
                          </details>
                        ) : label}
                      </th>
                      <td className="border-l px-2 align-top">{openSource ? supportedStatus : unsupportedStatus}</td>
                      <td className={openSource ? 'border-l px-2 align-top' : 'border-l bg-[color-mix(in_srgb,var(--action-primary)_12%,var(--popover))] px-2 align-top'}>{supportedStatus}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">按产品内置能力对比</p>
            <Button asChild size="sm" className="rounded-full bg-[var(--action-primary)] text-[var(--action-primary-foreground)] hover:bg-[var(--action-primary-hover)]">
              <a href={productUrl} target="_blank" rel="noopener noreferrer">
                了解 AgentCore <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
