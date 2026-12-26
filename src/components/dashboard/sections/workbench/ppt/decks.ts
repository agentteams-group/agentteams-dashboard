import type { TaskMetaDetail } from '../../task-detail-sheet';
import type { NodeFile } from '../../task-node-artifacts';

// A rework can produce multiple files with the same name. Open the exact
// accepted delivery first, keeping every revision available for chat links.
export function reviewDecks(files: NodeFile[], accepted?: NonNullable<TaskMetaDetail['task_completion']>['artifacts']) {
  const decks = files.filter(({ file }) => /\.pptx?$/i.test(file.name))
    .sort((a, b) => Number(a.file.name.includes('/')) - Number(b.file.name.includes('/')));
  if (Array.isArray(accepted)) {
    for (const ref of accepted) {
      if (!ref?.taskId || !ref.artifactId || !ref.version) continue;
      const index = decks.findIndex(({ task, file }) => task.runId === ref.taskId &&
        file.name === ref.name && file.artifactId === ref.artifactId && file.version === ref.version);
      if (index < 0) continue;
      if (index > 0) decks.unshift(...decks.splice(index, 1));
      break;
    }
  }
  return decks;
}
