'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { NodeFile } from '../../task-node-artifacts';

export type ReviewSource = {
  active: NodeFile;
  label: (_entry: NodeFile) => string;
};

export type WorkbenchReview = {
  reviewers: string[];
  activityHost: HTMLElement | null;
  recipient?: string;
  registerDraft?: (_fill: null | ((_text: string) => void)) => void;
  clear: () => void;
  mark?: {
    position: object;
    caption: string;
    file: string;
    request: string;
  };
  renderLinks?: (_text: string) => ReactNode;
};

export const WorkbenchReviewContext = createContext<WorkbenchReview | null>(null);
export const WorkbenchTaskContext = createContext<{ id: string; title: string; focus: string } | null>(null);

export function ReviewLinks({ text }: { text: string }) {
  const review = useContext(WorkbenchReviewContext);
  return text ? review?.renderLinks?.(text) ?? null : null;
}
