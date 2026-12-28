import { BlobPreconditionFailedError, del, get, put } from "@vercel/blob";

// Accounts live in a private Vercel Blob store, one JSON file each.
const blobs = {
  async read(path) {
    const found = await get(path, { access: "private", useCache: false });
    if (!found?.stream) return null;
    return { value: await new Response(found.stream).json(), etag: found.blob.etag };
  },
  async create(path, value) {
    try {
      await put(path, JSON.stringify(value), { access: "private", contentType: "application/json", allowOverwrite: false });
      return true;
    } catch (error) {
      if (await blobs.read(path)) return false;
      throw error;
    }
  },
  async replace(path, value, etag) {
    try {
      await put(path, JSON.stringify(value), { access: "private", contentType: "application/json", ifMatch: etag });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  },
  remove: path => del(path),
};

/** Same behaviour in memory, for tests and local development. Everything is lost on restart. */
export function memoryStore() {
  const files = new Map();
  let version = 0;
  const save = (path, value) => files.set(path, { text: JSON.stringify(value), etag: String((version += 1)) });
  return {
    async read(path) {
      const file = files.get(path);
      return file ? { value: JSON.parse(file.text), etag: file.etag } : null;
    },
    async create(path, value) {
      if (files.has(path)) return false;
      save(path, value);
      return true;
    },
    async replace(path, value, etag) {
      if (files.get(path)?.etag !== etag) return false;
      save(path, value);
      return true;
    },
    async remove(path) { files.delete(path); },
  };
}

const local = !process.env.VERCEL && !process.env.BLOB_READ_WRITE_TOKEN;
export const store = local ? memoryStore() : blobs;

/** Read, change and write back. Tries again if another request saved first. */
export async function update(path, change) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const file = await store.read(path);
    if (!file) return null;
    const next = await change(file.value);
    if (await store.replace(path, next, file.etag)) return next;
  }
  throw new Error("Too many saves at once");
}
