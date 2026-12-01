// Image relay for sharing on the web. Browsers may only read an image's bytes (to attach the
// picture itself to a share) when its archive allows that, and the Internet Archive and the
// Cleveland Museum of Art don't. This fetches their images for the app, and nothing else.
//
//   GET /api/image?u=<image address>
import { Buffer } from 'node:buffer';

const ALLOWED = /^([a-z0-9-]+\.)*(archive\.org|clevelandart\.org)$/;
const MAX_BYTES = 4 * 1024 * 1024; // Vercel functions can return about 4.5 MB

export default async function handler(req, res) {
  let url;
  try {
    url = new URL(String(req.query.u || ''));
  } catch {
    return res.status(400).send('Bad address');
  }
  if (url.protocol !== 'https:' || !ALLOWED.test(url.hostname)) return res.status(403).send('Not an archive image');

  let upstream;
  try {
    upstream = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Rummage image relay' } });
  } catch {
    return res.status(502).send('Archive unreachable');
  }
  // Redirects (the Internet Archive sends one to its storage servers) must stay on the archives.
  const landed = new URL(upstream.url);
  const type = upstream.headers.get('content-type') || '';
  if (!ALLOWED.test(landed.hostname) || !upstream.ok || !type.startsWith('image/')) return res.status(502).send('No image there');

  const body = Buffer.from(await upstream.arrayBuffer());
  if (body.length > MAX_BYTES) return res.status(413).send('Image too large');
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=604800');
  return res.status(200).send(body);
}
