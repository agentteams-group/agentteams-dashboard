export function diffRows(diff: string) {
  let before = 0, after = 0;
  let inHunk = false;
  return diff.split(/\r?\n/).map(text => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    let oldLine: number | undefined, newLine: number | undefined;
    let kind = 'meta';
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      inHunk = true;
    } else if (text.startsWith('diff --git ')) {
      inHunk = false;
    } else if (inHunk) {
      // Only count content lines. Git's no-newline marker consumes neither side.
      if (text.startsWith('-')) {
        oldLine = before++;
        kind = 'removed';
      } else if (text.startsWith('+')) {
        newLine = after++;
        kind = 'added';
      } else if (text.startsWith(' ')) {
        oldLine = before++;
        newLine = after++;
        kind = 'context';
      }
    }
    return { text, oldLine, newLine, kind };
  });
}
