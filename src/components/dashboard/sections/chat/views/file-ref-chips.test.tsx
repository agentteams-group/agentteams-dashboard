import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { FileRefChips, Gallery, matrixAlbum } from './file-ref-chips';

afterEach(cleanup);

function team(name: string) {
  return { name, key: 'teams/Design Team/shared/art/' + name, size: 1024,
    workspace: { kind:'team' as const, ownerName:'design' } };
}

it('keeps media outside the three-file limit and preserves selection on expansion', () => {
  render(<FileRefChips refs={['first.jpg','deck.pptx','clip.mp4','second.png','plan.pdf','one.md','two.txt','three.csv'].map(team)} />);
  const next = screen.getByRole('button', {name:'下一张'});
  fireEvent.click(next);
  expect(screen.getByRole('button', {name:'查看原图 second.png'})).toBeVisible();
  expect(screen.getByRole('button', {name:'播放视频 clip.mp4'})).toBeVisible();
  expect(screen.getByText('one.md')).toBeVisible();
  expect(screen.queryByText('two.txt')).toBeNull();
  fireEvent.click(screen.getByRole('button', {name:'展开其余 2 个文件'}));
  expect(screen.getByText('three.csv')).toBeVisible();
  expect(screen.getByRole('button', {name:'查看原图 second.png'})).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name:'收起文件'}));
  expect(screen.queryByText('three.csv')).toBeNull();
  fireEvent.keyDown(next, {key:'ArrowLeft'});
  expect(screen.getByRole('button', {name:'查看原图 first.jpg'})).toBeVisible();
});

it('identifies spreadsheet, markdown and plain text attachments even with mixed case extensions', () => {
  render(<FileRefChips refs={['plan.Xlsx','guide.md','notes.TXT'].map(team)} />);
  for (const label of ['XLSX','MD','TXT']) {
    expect(screen.getByText(label).parentElement?.querySelector('svg')).toBeVisible();
  }
});

it('uses the team-relative key and keeps a file fallback on image failure', () => {
  render(<FileRefChips refs={[team('photo.jpg')]} />);
  const img = screen.getByAltText('photo.jpg') as HTMLImageElement;
  expect(new URL(img.src).searchParams.get('key')).toBe('art/photo.jpg');
  expect(new URL(img.src).searchParams.get('team')).toBe('design');
  fireEvent.error(img);
  expect(screen.getByRole('link', {name:'下载 photo.jpg'})).toBeVisible();
});

it('does not load an unscoped or malformed reference as media', () => {
  const {container} = render(<FileRefChips refs={[{name:'photo.jpg',key:'https://example.org/photo.jpg'},
    {...team('clip.mp4'),key:'teams/Design Team/shared/../clip.mp4'}]} />);
  expect(container.querySelector('video,img,a')).toBeNull();
  expect(screen.getAllByText('查看路径')).toHaveLength(2);
});

it('keeps explicit Matrix albums ordered and rejects malformed or external items', () => {
  const images = ['cover', 'detail'].map(name => ({url:'mxc://example:8448/'+name, filename:name+'.png', caption:name}));
  const content = {msgtype:'m.image', url:images[0].url, 'com.agentteams.image_album':{version:1,images}};
  render(<Gallery images={matrixAlbum(content)!} />);
  expect(screen.getByText('cover')).toBeVisible();
  fireEvent.click(screen.getByRole('button', {name:'下一张'}));
  expect(screen.getByText('detail')).toBeVisible();
  expect(matrixAlbum({...content,url:images[1].url})).toBeUndefined();
  images[1].url = 'https://example.org/file';
  expect(matrixAlbum(content)).toBeUndefined();
});
