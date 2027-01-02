'use client';

import { useEffect } from 'react';

/**
 * 界面术语本地化层：把仍以英文/生硬译法展示的术语统一为规范中文。
 * 只处理渲染后的展示文案（文本节点和少量可见属性），不改业务逻辑、输入值或聊天正文。
 */

// 整词/短语替换，顺序有意义：先处理完整短语，再处理术语。
const REPLACEMENTS: Array<[RegExp, string]> = [
  [/AgentTeams助手/g, 'AgentTeams 助手'],
  [/团队负责人\s*·\s*Leader/g, '团队负责人'],
  [/执行成员\s*·\s*Worker/g, '执行成员'],
  [/L1\s*账号管理员验证/g, '一级账号管理员验证'],
  [/收起\s*L1\s*账号管理员验证/g, '收起一级账号管理员验证'],
  [/仅用\s*Controller\s*管理员\s*token\s*登录/g, '仅使用控制器管理员令牌登录'],
  [/收起\s*token\s*直接登录/g, '收起令牌直接登录'],
  [/编码执行/g, '代码执行'],
  [/限流与参考(?!信息)/g, '限流与参考信息'],
  [/嵌入直连/g, '内嵌直连'],
  [/\bTeam Admin\b/g, '团队管理员'],
  [/\bAPI Key\b/g, 'API 密钥'],
  [/\bAgent\b/g, '智能体'],
  [/\bLeader\b/g, '负责人'],
  [/\bWorker\b/g, '执行成员'],
  [/\bManager\b/g, '管理智能体'],
  [/\bHuman\b/g, '用户'],
  [/\bTracing\b/g, '链路追踪'],
  [/\bController\b/g, '控制器'],
  [/\bDashboard\b/g, '控制台'],
  [/\bTeam\b/g, '团队'],
  [/\bClose\b/g, '关闭'],
];

// 快速排除不含候选词的文本，避免遍历整页时做大量无用替换。
const HINT_RE = /Agent|Team|Worker|Leader|Manager|Human|Tracing|Controller|Dashboard|API Key|Close|编码执行|限流与参考|嵌入直连|L1|token/;

const SKIP_SELECTOR = [
  'script',
  'style',
  'noscript',
  'code',
  'pre',
  'kbd',
  'samp',
  'textarea',
  'svg',
  '[data-no-i18n]',
  '[data-chat-bubble]',
  '[contenteditable="true"]',
  '.font-mono',
  '[class*="font-mono"]',
].join(',');

const ATTRIBUTE_NAMES = ['placeholder', 'title', 'aria-label', 'alt'] as const;

function tidyChineseSpacing(text: string): string {
  return text
    .replace(/([\u3400-\u9fff\u3000-\u303f\uff00-\uffef])\s+(?=[\u3400-\u9fff\u3000-\u303f\uff00-\uffef])/g, '$1')
    .replace(/\s+([，。；：、！？）】》」])/g, '$1')
    .replace(/([（【《「])\s+/g, '$1');
}

function translateText(text: string): string {
  if (!text || !HINT_RE.test(text)) return text;
  let result = text;
  for (const [pattern, value] of REPLACEMENTS) {
    if (pattern.test(result)) {
      pattern.lastIndex = 0;
      result = result.replace(pattern, value);
      pattern.lastIndex = 0;
    }
  }
  if (result === text) return text;
  return tidyChineseSpacing(result);
}

function isSkipped(el: Element | null): boolean {
  if (!el) return true;
  return Boolean(el.closest(SKIP_SELECTOR));
}

function translateTextNode(node: Text): void {
  if (isSkipped(node.parentElement)) return;
  const next = translateText(node.nodeValue ?? '');
  if (next !== node.nodeValue) node.nodeValue = next;
}

function translateAttributes(el: Element): void {
  if (isSkipped(el)) return;
  for (const name of ATTRIBUTE_NAMES) {
    const old = el.getAttribute(name);
    if (old === null) continue;
    const next = translateText(old);
    if (next !== old) el.setAttribute(name, next);
  }
}

function translateSubtree(root: Element): void {
  if (isSkipped(root)) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE && !isSkipped(node.parentElement)) {
      textNodes.push(node as Text);
    }
    node = walker.nextNode();
  }
  for (const textNode of textNodes) translateTextNode(textNode);

  translateAttributes(root);
  root.querySelectorAll(`[${ATTRIBUTE_NAMES.join('],[')}]`).forEach(translateAttributes);
}

export function ZhLocalizer() {
  useEffect(() => {
    const root = document.body;
    if (!root) return;

    translateSubtree(root);

    // 标题由 Next 的 metadata 提供，但这里也兜底处理动态标题。
    const translateTitle = () => {
      const titleEl = document.querySelector('title');
      if (!titleEl) return;
      const next = translateText(titleEl.textContent ?? '');
      if (next !== titleEl.textContent) titleEl.textContent = next;
    };
    translateTitle();
    const titleEl = document.querySelector('title');
    const titleObserver = titleEl
      ? new MutationObserver(() => translateTitle())
      : null;
    if (titleEl) titleObserver?.observe(titleEl, { childList: true, characterData: true, subtree: true });

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          if (mutation.target.nodeType === Node.TEXT_NODE) translateTextNode(mutation.target as Text);
          continue;
        }
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((added) => {
            if (added.nodeType === Node.TEXT_NODE) translateTextNode(added as Text);
            else if (added.nodeType === Node.ELEMENT_NODE) translateSubtree(added as Element);
          });
          continue;
        }
        if (mutation.type === 'attributes' && mutation.target.nodeType === Node.ELEMENT_NODE) {
          translateAttributes(mutation.target as Element);
        }
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRIBUTE_NAMES],
    });

    return () => {
      observer.disconnect();
      titleObserver?.disconnect();
    };
  }, []);

  return null;
}
