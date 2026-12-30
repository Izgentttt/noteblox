// Remplace les services de Claude : tout est gardé dans IndexedDB, sur l'appareil.
{
const open = new Promise((ok, no) => {
  const r = indexedDB.open('noteblox', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('docs'); r.result.createObjectStore('blobs'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => {
  const db = await open;
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), q = fn(t.objectStore(store));
    const bad = () => { const e = t.error || q?.error; no({ code: e?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'unavailable', message: String(e) }); };
    t.oncomplete = () => ok(q?.result); t.onerror = bad; t.onabort = bad;
  });
};
const subs = new Map(), copy = o => JSON.parse(JSON.stringify(o));
const range = c => IDBKeyRange.bound(c + '|', c + '|\uffff');
const list = async c => {
  const [k, v] = await Promise.all([run('docs', 'readonly', s => s.getAllKeys(range(c))), run('docs', 'readonly', s => s.getAll(range(c)))]);
  return { metadata: { fromCache: false }, docs: k.map((x, i) => ({ id: x.slice(c.length + 1), data: () => v[i] })) };
};
const tell = async c => { for (const f of subs.get(c) || []) f(await list(c)); };
const collection = c => ({
  doc: id => {
    const key = c + '|' + id, get = () => run('docs', 'readonly', s => s.get(key));
    return {
      get: async () => { const v = await get(); return { exists: !!v, data: () => v }; },
      set: async v => { await run('docs', 'readwrite', s => s.put(copy(v), key)); await tell(c); },
      update: async v => { await run('docs', 'readwrite', s => { const q = s.get(key); q.onsuccess = () => q.result && s.put({ ...q.result, ...copy(v) }, key); return q; }); await tell(c); },
      delete: async () => { await run('docs', 'readwrite', s => s.delete(key)); await tell(c); }
    };
  },
  onSnapshot: (f, bad) => { if (!subs.has(c)) subs.set(c, new Set()); subs.get(c).add(f); list(c).then(f, bad); }
});
const putBlob = (id, type, buf) => run('blobs', 'readwrite', s => s.put({ type, buf }, id));
const assets = {
  upload: async b => { const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); await putBlob(id, b.type, await b.arrayBuffer()); return { id }; },
  delete: id => run('blobs', 'readwrite', s => s.delete(id))
};
// Les images passent par le service worker : on attend qu'il soit actif.
const sw = (async () => {
  if (!navigator.serviceWorker) return;
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(ok => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 4000); });
})().catch(() => {});
navigator.storage?.persist?.().catch(() => {});
window.claude = { local: { putBlob }, use: async n => { await sw; return { db: { collection }, user: { id: async () => 'moi' }, assets }[n] || null; } };
}
