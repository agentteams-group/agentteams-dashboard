'use client';

import { createContext } from 'react';

// Task details own the compact navigation preference until they unmount.
export const TaskNavigation = createContext<((_focused: boolean) => void) | null>(null);
