import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { readAvatar, readAvatarMotion, writeAvatarMotion } from './avatar-storage';
import { MAX_AVATAR_BYTES, isTeamAssistantAvatar } from './avatars';

export function avatarMotionEnabled() {
  return !!process.env.AGENTTEAMS_AVATAR_MOTION_PYTHON;
}

function renderMotion(source: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.AGENTTEAMS_AVATAR_MOTION_PYTHON!, [
      join(process.cwd(), 'scripts', 'animate-avatar.py'),
    ], {
      encoding: 'buffer',
      maxBuffer: MAX_AVATAR_BYTES,
      timeout: 15_000,
    }, (error, output) => {
      if (error) return reject(error);
      if (output.length && (output.toString('ascii', 0, 4) !== 'RIFF' || output.toString('ascii', 8, 12) !== 'WEBP')) {
        return reject(new Error('Avatar motion renderer returned an invalid image'));
      }
      resolve(output);
    });
    child.stdin?.on('error', reject);
    child.stdin?.end(source);
  });
}

const pending: Array<{ name: string; image: Buffer }> = [];
let rendering = false;

export async function generateTeamAssistantAvatarMotion(name: string, source: Buffer, workerResponse: Response) {
  const worker = await workerResponse.json().catch(() => null);
  if (!worker || !isTeamAssistantAvatar(worker)) return;
  if (pending.length >= 24 || pending.some(job => job.name === name && job.image.equals(source))) return;
  pending.push({ name, image: source });
  if (rendering) return;
  rendering = true;
  try {
    while (pending.length) {
      const { name: workerName, image } = pending.shift()!;
      try {
        if (!(await readAvatar('agent', workerName)).equals(image)) continue;
        if (await readAvatarMotion(workerName, image) !== null) continue;
        await writeAvatarMotion(workerName, image, await renderMotion(image));
      } catch (error) {
        // The saved static avatar is already available even if motion generation fails.
        console.warn('[avatars] Could not generate team assistant avatar motion', error instanceof Error ? error.message : 'Unknown error');
      }
    }
  } finally {
    rendering = false;
  }
}
