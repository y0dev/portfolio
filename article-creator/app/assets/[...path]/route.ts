import { readFile } from 'fs/promises';
import path from 'path';

/**
 * Serves the portfolio's public/assets folder at /assets/* so the generated preview
 * (hero image, headshot, content images) resolves the same paths as the live site.
 */
const ASSETS_DIR = path.join(process.cwd(), '..', 'public', 'assets');

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
};

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  const filePath = path.resolve(ASSETS_DIR, ...segments);

  // Never serve anything outside the assets folder
  if (!filePath.startsWith(ASSETS_DIR + path.sep)) {
    return new Response('Not found', { status: 404 });
  }

  try {
    const file = await readFile(filePath);
    const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    return new Response(new Uint8Array(file), {
      headers: { 'Content-Type': contentType, 'Cache-Control': 'no-cache' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
