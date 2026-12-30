const V = 'noteblox-1', FILES = ['./', 'local.js', 'manifest.webmanifest', 'icon.png', 'icon-512.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('noteblox-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
const read = id => new Promise((ok, no) => {
  const r = indexedDB.open('noteblox', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('blobs'); };
  r.onerror = no;
  r.onsuccess = () => { const q = r.result.transaction('blobs').objectStore('blobs').get(id); q.onsuccess = () => { ok(q.result); r.result.close(); }; q.onerror = no; };
});
async function file(req, id) {
  const f = await read(id);
  if (!f) return new Response('', { status: 404 });
  const n = f.buf.byteLength, type = f.type || 'application/octet-stream';
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'" };
  if (!/^(image\/(?!svg)|video\/|audio\/|font\/)|^application\/pdf$/.test(type)) h['Content-Disposition'] = 'attachment';
  if (type === 'application/pdf') delete h['Content-Security-Policy'];
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (m && (m[1] || m[2])) {
    const a = m[1] ? +m[1] : Math.max(0, n - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
    if (a > b) return new Response('', { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
    return new Response(f.buf.slice(a, b + 1), { status: 206, headers: { ...h, 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': String(b - a + 1) } });
  }
  return new Response(f.buf, { headers: { ...h, 'Content-Length': String(n) } });
}
async function fresh(req) {
  const c = await caches.open(V);
  try { const r = await fetch(req.url, { cache: 'no-cache' }); if (r.ok) c.put(req, r.clone()); return r; }
  catch (e) { return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && await c.match('./')) || Response.error(); }
}
async function kept(req) {
  const c = await caches.open(V), old = await c.match(req);
  if (old) return old;
  const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r;
}
addEventListener('fetch', e => {
  const u = new URL(e.request.url), at = u.pathname.indexOf('/_blob/');
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) e.respondWith(at >= 0 ? file(e.request, decodeURIComponent(u.pathname.slice(at + 7))) : fresh(e.request));
  else if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) e.respondWith(kept(e.request));
});
