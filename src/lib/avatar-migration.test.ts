import {test,expect} from 'vitest';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrateAvatars} from './avatar-migration';

test('startup copies only avatars and leaves current Controller images intact', async () => {
 const dir = await mkdtemp(join(tmpdir(),'avatar-'));
 const target = join(dir,'controller');
 const file = 'a'.repeat(64)+'.png';
 try {
  await mkdir(target);
  await writeFile(join(dir,file),'old');
  await writeFile(join(dir,'config.json'),'private');
  await expect(migrateAvatars(dir,target)).rejects.toThrow();
  await writeFile(join(target,'.controller-avatars'),'');
  await migrateAvatars(dir,target);
  expect(await readFile(join(target,file),'utf8')).toBe('old');
  await writeFile(join(target,file),'new');
  await migrateAvatars(dir,target);
  expect(await readFile(join(target,file),'utf8')).toBe('new');
  expect(await readFile(join(dir,file),'utf8')).toBe('old');
  await expect(readFile(join(target,'config.json'))).rejects.toThrow();
 } finally {await rm(dir,{recursive:true,force:true});}
});
