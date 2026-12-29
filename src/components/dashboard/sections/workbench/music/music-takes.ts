import type { NodeFile } from '../../task-node-artifacts';

// Publishing an existing preview as output changes its artifact ID, but not its bytes.
export function playbackKey(entry: NodeFile) {
  const { task, file } = entry;
  return file.version && /^music-v\d+-[\w-]+\.(mp3|wav)$/.test(file.name)
    ? JSON.stringify([task.runId, file.name, file.version]) : entry.key;
}

export function takeTitle(entry: NodeFile) {
  const version = entry.file.name.match(/^music-v(\d+)-[\w-]+\.(mp3|wav)$/)?.[1];
  return version ? '第 ' + Number(version) + ' 版' : entry.file.name.split('/').pop() || entry.file.name;
}

// Only pair exports produced by the same HappyShrimp job in the same task.
// Unrelated audio files may share a basename or have distinct versions.
export function musicTakes(files: NodeFile[]) {
  const exports = new Map<string, NodeFile[]>();
  for (const entry of files) {
    const job = entry.file.name.match(/^(music-[\w-]+)\.(mp3|wav)$/);
    const id = job ? JSON.stringify([entry.task.runId, job[1]]) : entry.key;
    const group = exports.get(id) ?? [];
    group.push(entry);
    exports.set(id, group);
  }
  return Array.from(exports.values()).flatMap(group => {
    const mp3 = group.find(entry => entry.file.name.endsWith('.mp3'));
    const wav = group.find(entry => entry.file.name.endsWith('.wav'));
    if (group.length === 2 && mp3 && wav) return [{ preview: mp3, downloads: [mp3, wav] }];
    return group.map(preview => ({ preview, downloads: [preview] }));
  });
}
