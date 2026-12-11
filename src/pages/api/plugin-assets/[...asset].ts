import send from '@fastify/send';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NextApiRequest } from 'next';

export const config = { api: { bodyParser: false, responseLimit: false } };

function isPublicSegment(part: string) {
  return part.length > 0 && !part.startsWith('.') && !/[\\/\0]/.test(part) &&
    (process.platform !== 'win32' || !part.includes(':'));
}

export default async function servePluginAsset(req: IncomingMessage & Pick<NextApiRequest, 'query'>, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const parts = req.query.asset;
  if (!Array.isArray(parts) || parts.length < 2 || !parts.every(isPublicSegment)) {
    res.writeHead(404).end();
    return;
  }

  const root = path.join(process.cwd(), 'public', 'plugins');
  let relativePath: string;
  try {
    const [base, file] = await Promise.all([realpath(root), realpath(path.join(root, ...parts))]);
    relativePath = path.relative(base, file);
    if (path.isAbsolute(relativePath) || !relativePath.split(path.sep).every(isPublicSegment)) {
      res.writeHead(404).end();
      return;
    }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      res.writeHead(404).end();
      return;
    }
    throw error;
  }

  const encodedPath = relativePath.split(path.sep).map(encodeURIComponent).join('/');
  const result = await send(req, encodedPath, { root, index: false, dotfiles: 'ignore' });
  if (result.type === 'directory') {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(result.statusCode, result.headers);
  await pipeline(result.stream, res);
}
