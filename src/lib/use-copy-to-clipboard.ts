'use client';

import { useState, useCallback, useRef, useEffect } from 'react';

interface UseCopyToClipboardOptions {
  resetMs?: number;
  onCopy?: (_text: string) => void;
}

/**
 * Write to the clipboard and truthfully return whether it succeeded.
 *
 * `navigator.clipboard` exists only in secure contexts (https or localhost), while this product's
 * common deployment is an http address on a company intranet: there `navigator.clipboard` is
 * undefined, the former `await navigator.clipboard.writeText(...)` threw a
 * TypeError swallowed by catch, so clicking "copy" did nothing and the failure was invisible
 * (plan v3 B-4). Hence a textarea + execCommand fallback.
 */
async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied or page lost focus: fall through to the fallback below.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function useCopyToClipboard({ resetMs = 2000, onCopy }: UseCopyToClipboardOptions = {}) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const copy = useCallback(
    async (text: string) => {
      const ok = await writeClipboardText(text);
      if (!ok) {
        setCopied(false);
        return false;
      }
      setCopied(true);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setCopied(false), resetMs);
      onCopy?.(text);
      return true;
    },
    [resetMs, onCopy]
  );

  return { copied, copy };
}
