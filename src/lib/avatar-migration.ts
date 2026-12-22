import { randomUUID } from 'node:crypto';
import { access, link, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// The target must be the mounted Controller avatar subdirectory, never its whole volume.
export async function migrateAvatars(source: string, target: string) {
  await access(join(target,'.controller-avatars'));
  const entries = await readdir(source, { withFileTypes:true }).catch((err:NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return [];
    throw err;
  });
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9]{64}\.png(?:\.motion|\.poses)?$/.test(entry.name)) continue;
    const dest = join(target,entry.name);
    const temp = join(target,'.migration-' + randomUUID());
    try {
      const data = await readFile(join(source,entry.name));
      await writeFile(temp,data,{flag:'wx',mode:0o600});
      if (!data.equals(await readFile(temp))) throw new Error('Avatar copy failed verification');
      // Atomic create without replacing a concurrent upload or a newer Controller copy.
      await link(temp,dest);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    } finally { await rm(temp,{force:true}); }
  }
}
