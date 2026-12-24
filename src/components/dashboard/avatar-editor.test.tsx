import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { builtInAvatarCatalog } from '@/lib/avatars';
import { AvatarEditor } from './avatar-editor';

afterEach(cleanup);

it('shows all 24 portraits in catalog order without gender groups', () => {
  const client = new QueryClient();
  client.setQueryData(['avatar-presets', 'human'], builtInAvatarCatalog('human'));
  render(
    <QueryClientProvider client={client}>
      <AvatarEditor kind="human" name="alice" onClose={() => {}} />
    </QueryClientProvider>,
  );

  const gallery = within(screen.getByRole('group', { name: '预设头像' }));
  expect(gallery.queryAllByRole('group')).toHaveLength(0);
  const portraits = gallery.getAllByRole('button');
  expect(portraits.map(button => button.getAttribute('aria-label'))).toEqual(
    Array.from({ length: 24 }, (_, index) => '手绘人物 ' + (index + 1)),
  );
  fireEvent.click(portraits[23]);
  expect(portraits[23].getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(screen.getByRole('button', { name: '几何图形' }));
  expect(gallery.queryAllByRole('group')).toHaveLength(0);
  expect(gallery.getAllByRole('button')).toHaveLength(6);
});
