'use client';

import { useEffect } from 'react';

export function FocusModality() {
  useEffect(() => {
    const root = document.documentElement;
    const onPointer = () => root.setAttribute('data-pointer-focus', '');
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') root.removeAttribute('data-pointer-focus');
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey, true);
      root.removeAttribute('data-pointer-focus');
    };
  }, []);

  return null;
}
