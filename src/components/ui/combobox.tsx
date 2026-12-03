'use client';

// A searchable Combobox that also allows free input (Popover + Input + candidate list).
//
// Why not Select: candidates for fields like model authorization / CodingCLI model name / provider
// come from gateway config, and manual entry must still work when config is missing (fail-open input path); a plain Select
// would lock users into empty candidates. allowCustom defaults to true: typing writes straight back to value; Enter/
// blur only collapse (value already committed, not lost). With allowCustom=false typing only filters,
// and blur reverts to the selected value.
//
// No new dependency: Popover uses the existing @radix-ui/react-popover; style tokens match Select.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { $t } from '@/lib/i18n';

export interface ComboboxProps {
  value: string;
  options: readonly string[];
  onChange: (_value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** false = can only pick from candidates (typing only filters); default true = free input allowed. */
  allowCustom?: boolean;
  id?: string;
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  /** Hint when there are no candidates (only needed with allowCustom=false; with true the list just collapses). */
  emptyText?: string;
  /** Render candidates outside a scrolling dialog, anchored below the field. */
  portal?: boolean;
}

export function Combobox({
  value,
  options,
  onChange,
  placeholder,
  disabled,
  allowCustom = true,
  id,
  className,
  inputClassName,
  ariaLabel,
  emptyText = $t('components.ui.combobox.Combobox.1'),
  portal = false,
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // -1 = not set by arrow keys/hover; Enter is treated as free input (does not hijack the user's typed value).
  const [active, setActive] = useState(-1);
  const [draft, setDraft] = useState<string | null>(null);
  const listId = useId();
  const listRef = useRef<HTMLUListElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const unique = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of options) {
      const item = raw.trim();
      if (!item || seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  }, [options]);

  const query = search.trim().toLowerCase();
  const filtered = query
    ? unique.filter((item) => item.toLowerCase().includes(query))
    : unique;
  const text = draft ?? value;
  const activeIndex = filtered.length > 0 && active >= 0 ? Math.min(active, filtered.length - 1) : -1;
  const showList = open && !disabled && (filtered.length > 0 || !allowCustom);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearCloseTimer();
    setOpen(false);
    setSearch('');
    setActive(-1);
    setDraft(null);
  }, [clearCloseTimer]);

  useEffect(() => {
    if (activeIndex < 0 || !listRef.current) return;
    const node = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, showList]);

  useEffect(() => {
    if (!showList) return;
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [close, showList]);

  const choose = (next: string) => {
    onChange(next);
    close();
  };

  const openList = () => {
    clearCloseTimer();
    setOpen(true);
    setSearch('');
    setActive(-1);
  };

  const handleInput = (next: string) => {
    setOpen(true);
    setSearch(next);
    setActive(-1);
    if (allowCustom) onChange(next);
    else setDraft(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setSearch('');
        setActive(0);
        return;
      }
      if (filtered.length === 0) return;
      setActive((prev) => (prev + 1 >= filtered.length ? 0 : prev + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setSearch('');
        setActive(filtered.length - 1);
        return;
      }
      if (filtered.length === 0) return;
      setActive((prev) => (prev - 1 < 0 ? filtered.length - 1 : prev - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (showList && activeIndex >= 0) {
        choose(filtered[activeIndex]);
        return;
      }
      // Free input: the value was committed while typing, Enter only collapses; when free input is not allowed, revert the draft.
      close();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (portal) event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Tab') close();
  };

  const CandidateList = portal ? PopoverContent : 'div';
  const content = (
    <div ref={containerRef} className={cn('relative w-full min-w-0', className)}>
      <Input
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          showList && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
        }
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        className={cn('pr-8', inputClassName)}
        onChange={(event) => handleInput(event.target.value)}
        onFocus={() => {
          if (!disabled) openList();
        }}
        onClick={() => {
          if (!open && !disabled) openList();
        }}
        onBlur={() => {
          // Do not close: when clicking an inline candidate directly, blur precedes mousedown/click;
          // closing is left to external pointerdown / Escape / Tab.
          if (!allowCustom) setDraft(null);
        }}
        onKeyDown={handleKeyDown}
      />
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      {showList ? (
        <CandidateList
          ref={popupRef}
          className={cn(
            'z-50 min-w-40 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
            portal
              ? 'max-h-[min(240px,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) overscroll-contain'
              : 'absolute top-full left-0 mt-1 max-h-[min(50vh,260px)] w-full',
          )}
          {...(portal ? {
            align: 'start' as const,
            side: 'bottom' as const,
            collisionPadding: 8,
            onOpenAutoFocus: (event: Event) => event.preventDefault(),
            onCloseAutoFocus: (event: Event) => event.preventDefault(),
            // Keep the parent dialog's document-level scroll lock from cancelling popup scrolling.
            onWheel: (event: React.WheelEvent) => event.stopPropagation(),
            onTouchMove: (event: React.TouchEvent) => event.stopPropagation(),
            onEscapeKeyDown: (event: globalThis.KeyboardEvent) => event.stopPropagation(),
            onInteractOutside: (event: CustomEvent) => {
              if (containerRef.current?.contains(event.target as Node)) event.preventDefault();
            },
          } : {})}
        >
          <ul ref={listRef} id={listId} role="listbox" className="space-y-0.5">
            {filtered.map((item, index) => {
              const selected = item === value;
              return (
                <li
                  key={item}
                  id={`${listId}-option-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={selected}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                    portal && 'sm:min-h-8',
                    index === activeIndex && 'bg-accent text-accent-foreground',
                  )}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    choose(item);
                  }}
                  onClick={() => choose(item)}
                >
                  <span className="min-w-0 flex-1 truncate">{item}</span>
                  {selected ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                </li>
              );
            })}
            {filtered.length === 0 ? (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">{emptyText}</li>
            ) : null}
          </ul>
        </CandidateList>
      ) : null}
    </div>
  );

  return portal ? (
    <Popover open={showList} onOpenChange={(next) => { if (!next) close(); }}>
      <PopoverAnchor asChild>{content}</PopoverAnchor>
    </Popover>
  ) : content;

}
