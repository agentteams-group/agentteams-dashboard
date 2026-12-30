import { expect, it } from 'vitest';
import { discoverWorkbenches, workbenchView } from './discovery';

it('discovers domain views from delivered files without changing a Task plan', () => {
  const files = ['draft.PPTX', 'final.MOV', 'mix.FLAC', 'main.swift'];
  expect([...discoverWorkbenches({}, ['交付清单'], files, false)]).toEqual(['slides', 'review', 'music', 'development']);
  for (const name of ['x.kt', 'x.vue', 'x.tsx', 'x.jsx', 'x.patch', 'x.sql']) {
    expect([...discoverWorkbenches({}, [], [name], false)]).toEqual(['development']);
  }
  expect([...discoverWorkbenches({}, ['整理清单'], ['a.pdf', 'x.json'], true)]).toEqual([]);
});

it('keeps explicit selections, including opt-out, authoritative', () => {
  for (const tags of [[], ['future'], ['ppt', 'music']]) {
    const selected = discoverWorkbenches({workbenches: tags}, ['开发视频剪辑'], ['x.go'], true);
    expect([...selected]).toEqual(tags.includes('ppt') ? ['slides', 'music'] : []);
  }
});

it('does not suggest a workbench from sensitive metadata', () => {
  const selected = discoverWorkbenches({
    task_files: { artifacts: { a: { name: 'private.mp4', sensitive: true }, b: { name: 'mix.wav' } } },
    task_completion: {artifacts: [{taskId:'t', name:'private.pptx', artifactId:'a', version:'v1', sensitive:true}]},
  }, [], [], false);
  expect([...selected]).toEqual(['music']);
});

it('maps known workbench links only', () => {
  expect(['ppt', 'video', 'music', 'development', 'review', 'unknown', null].map(workbenchView))
    .toEqual(['slides', 'review', 'music', 'development', 'review', undefined, undefined]);
});
