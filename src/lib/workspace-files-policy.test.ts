import { describe, expect, it } from 'vitest';
import {
  isKnowledgeBaseWritablePath,
  validateKnowledgeBaseWritePath,
} from './workspace-files-policy';

describe('knowledge base write allowlist', () => {
  it.each([
    'MEMORY.md',
    'memory',
    'memory/2026-09-15.md',
    'memory/2026-09-15/topic.md',
    'digest',
    'digest/wiki/index.md',
    'digest/wiki/sub/page.md',
    'memory/a..b.md',
  ])('accepts %s', (path) => {
    expect(validateKnowledgeBaseWritePath(path)).toBeNull();
    expect(isKnowledgeBaseWritablePath(path)).toBe(true);
  });

  it.each([
    ['', 'path is required (memory/ or digest/)'],
    ['/MEMORY.md', 'path must be a relative POSIX path'],
    ['memory\\notes.md', 'path must be a relative POSIX path'],
    ['memory/a\0b.md', 'path must be a relative POSIX path'],
    ['MEMORY.md\\', 'path must be a relative POSIX path'],
    ['memory/a/b/c/d.md', 'path is too deep'],
    ['memory/a/b/c/d', 'path is too deep'],
    ['memory//notes.md', 'path contains an invalid segment'],
    ['memory/./notes.md', 'path contains an invalid segment'],
    ['memory/../SOUL.md', 'path contains an invalid segment'],
    ['../MEMORY.md', 'path contains an invalid segment'],
    ['memory/../../SOUL.md', 'path contains an invalid segment'],
    ['.qwenpaw/agent.json', 'hidden paths are not accessible'],
    ['.copaw/agent.json', 'hidden paths are not accessible'],
    ['.git/config', 'hidden paths are not accessible'],
    ['.reme_store_v1/index.json', 'hidden paths are not accessible'],
    ['.skill.json.lock', 'hidden paths are not accessible'],
    ['memory/.hidden', 'hidden paths are not accessible'],
    ['memory/x/.hidden', 'hidden paths are not accessible'],
    ['digest/.keep', 'hidden paths are not accessible'],
    ['MEMORY.md/notes.md', 'file roots are single top-level files (e.g. MEMORY.md); use memory/ or digest/ for nested paths'],
    ['SOUL.md', 'path is not in the knowledge base allowlist'],
    ['PROFILE.md', 'path is not in the knowledge base allowlist'],
    ['AGENTS.md', 'path is not in the knowledge base allowlist'],
    ['TODO.md', 'path is not in the knowledge base allowlist'],
    ['MEMORY.MD', 'path is not in the knowledge base allowlist'],
    ['memoryX/notes.md', 'path is not in the knowledge base allowlist'],
    ['digestx', 'path is not in the knowledge base allowlist'],
    ['memories/x.md', 'path is not in the knowledge base allowlist'],
    ['checkpoints/shadow.git', 'path is not in the knowledge base allowlist'],
    ['skills/some-skill.md', 'path is not in the knowledge base allowlist'],
  ])('rejects %s with %s', (path, reason) => {
    expect(validateKnowledgeBaseWritePath(path)).toBe(reason);
    expect(isKnowledgeBaseWritablePath(path)).toBe(false);
  });

  it('bounds each segment at 255 UTF-8 bytes', () => {
    const exact = `memory/${'é'.repeat(126)}.md`; // 126*2 + 3 = 255 bytes
    expect(validateKnowledgeBaseWritePath(exact)).toBeNull();
    const tooLong = `memory/${'é'.repeat(127)}.md`; // 127*2 + 3 = 257 bytes
    expect(validateKnowledgeBaseWritePath(tooLong)).toBe('path segment is too long');
    expect(validateKnowledgeBaseWritePath(`memory/${'a'.repeat(256)}`)).toBe('path segment is too long');
  });
});
