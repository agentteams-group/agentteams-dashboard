import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MediaViewer } from './media-viewer';

afterEach(cleanup);
it('mounts fullscreen media outside the message layer and closes on Escape', () => {
  const close = vi.fn();
  const {container} = render(<div style={{ isolation: 'isolate' }}>
    <MediaViewer filename="photo.png" src="/image" onClose={close}/>
  </div>);
  const dialog = screen.getByRole('dialog', {name: '图片预览 photo.png'});
  expect(container.contains(dialog)).toBe(false);
  fireEvent.keyDown(dialog, {key:'Escape'});
  expect(close).toHaveBeenCalledTimes(1);
});
