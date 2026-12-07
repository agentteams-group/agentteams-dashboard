import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { builtInAvatarCatalog } from '@/lib/avatars';
import { AvatarEditor } from './avatar-editor';

afterEach(cleanup);

it('shows twelve male portraits on the left and twelve female portraits on the right', () => {
  const client = new QueryClient();
  client.setQueryData(['avatar-presets', 'human'], builtInAvatarCatalog('human'));
  render(
    <QueryClientProvider client={client}>
      <AvatarEditor kind="human" name="alice" onClose={() => {}} />
    </QueryClientProvider>,
  );

  const gallery = within(screen.getByRole('group', { name: '预设头像' }));
  const [men, women] = gallery.getAllByRole('group');
  const portraitIds = (group: HTMLElement) => within(group).getAllByRole('button').map(button => button.getAttribute('aria-label'));
  expect(men.getAttribute('aria-label')).toBe('男生');
  expect(women.getAttribute('aria-label')).toBe('女生');
  expect(portraitIds(men)).toEqual([4, 5, 6, 9, 11, 12, 14, 17, 18, 21, 23, 24].map(id => `手绘人物 ${id}`));
  expect(portraitIds(women)).toEqual([1, 2, 3, 7, 8, 10, 13, 15, 16, 19, 20, 22].map(id => `手绘人物 ${id}`));

  fireEvent.click(screen.getByRole('button', { name: '几何图形' }));
  expect(gallery.queryAllByRole('group')).toHaveLength(0);
  expect(gallery.getAllByRole('button')).toHaveLength(6);
});
