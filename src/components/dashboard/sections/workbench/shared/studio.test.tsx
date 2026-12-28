import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

afterEach(cleanup);

it('keeps the studio above page panels and below both layers of task chat dialogs', () => {
  const css = readFileSync(resolve(__dirname, 'studio.module.css'), 'utf8');
  const studioZ = Number(css.match(/\.studio\s*\{[^}]*z-index:\s*(\d+)/)?.[1]);
  expect(studioZ).toBeGreaterThan(40);

  render(
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>选择协作文件</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  for (const slot of ['dialog-overlay', 'dialog-content']) {
    const layer = document.querySelector(`[data-slot="${slot}"]`);
    expect(Number(layer?.className.match(/\bz-(\d+)\b/)?.[1])).toBeGreaterThan(studioZ);
  }
});
