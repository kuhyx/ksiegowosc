// The memfs on the browser's disk: one IndexedDB record holds every file.
import { clean, dirty, files } from "./memfs";

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open("ksiegowosc", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("disk");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const run = async <T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((ok, no) => {
    const t = db.transaction("disk", mode), r = act(t.objectStore("disk"));
    t.oncomplete = () => { db.close(); ok(r.result); };
    t.onerror = () => { db.close(); no(t.error); };
  });
};

export async function load(): Promise<void> {
  const kept = (await run("readonly", (s) => s.get("files"))) as [string, Uint8Array | null, number][] | undefined;
  const { Buffer } = await import("buffer");
  for (const [p, data, mtime] of kept ?? []) files.set(p, { data: data && Buffer.from(data), mtime });
  clean();
}

export async function save(): Promise<void> {
  if (!dirty) return;
  clean();
  await run("readwrite", (s) => s.put([...files].map(([p, n]) => [p, n.data && new Uint8Array(n.data), n.mtime]), "files"));
}
