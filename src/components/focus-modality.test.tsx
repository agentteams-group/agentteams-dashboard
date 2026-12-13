import { fireEvent, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { FocusModality } from './focus-modality';

it('keeps pointer styling while typing and restores focus cues on Tab', () => {
  const { unmount } = render(<FocusModality />);
  const root = document.documentElement;

  fireEvent.pointerDown(document.body);
  expect(root.hasAttribute('data-pointer-focus')).toBe(true);
  fireEvent.keyDown(document.body, { key: 'a' });
  expect(root.hasAttribute('data-pointer-focus')).toBe(true);
  fireEvent.keyDown(document.body, { key: 'Tab', shiftKey: true });
  expect(root.hasAttribute('data-pointer-focus')).toBe(false);

  fireEvent.pointerDown(document.body);
  unmount();
  expect(root.hasAttribute('data-pointer-focus')).toBe(false);
});
