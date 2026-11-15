// Kept clips live in the phone's browser (IndexedDB), so a reload or closed tab loses nothing.
const DB = 'zz-recorder', STORE = 'clips';
let dbp;
function db() {
  return dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => ok(req && req.result);
    tx.onerror = () => no(tx.error);
    tx.onabort = () => no(tx.error || new Error('aborted'));
  });
}
const key = (lang, id) => lang + '|' + id;

// Blobs are stored with their type: { type, buf } (Safari is unreliable storing Blob directly).
export async function saveClip(lang, id, blob) {
  const buf = await blob.arrayBuffer();
  await run('readwrite', s => s.put({ type: blob.type, buf }, key(lang, id)));
}
export async function getClip(lang, id) {
  const v = await run('readonly', s => s.get(key(lang, id)));
  return v ? new Blob([v.buf], { type: v.type }) : undefined;
}
export function deleteClip(lang, id) {
  return run('readwrite', s => s.delete(key(lang, id)));
}
export async function listIds(lang) {
  const keys = await run('readonly', s => s.getAllKeys());
  return keys.filter(k => k.startsWith(lang + '|')).map(k => k.slice(lang.length + 1));
}
