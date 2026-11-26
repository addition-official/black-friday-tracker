// Private photo storage, using Netlify Blobs (built into Netlify, no extra account).
//
//   POST   /api/img        upload one photo (raw image bytes)  -> { url: "/api/img/<id>" }
//   GET    /api/img/<id>   the photo
//   DELETE /api/img/<id>   remove the photo
//
// Every request needs the same passcode as the list (TRACKER_PASSCODE), including viewing,
// so photos are only visible to people who know it. Netlify Blobs has no public links.

import { getStore } from "@netlify/blobs";

const MAX_BYTES = 3 * 1024 * 1024;   // the page shrinks photos to ~200 KB before uploading
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const env = (k) => (globalThis.Netlify?.env?.get(k) ?? process.env[k] ?? "").trim();
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// Built as a factory so tests can pass in a fake store.
export function makeHandler(openStore) {
  return async (req) => {
    const passcode = env("TRACKER_PASSCODE");
    if (passcode && req.headers.get("x-tracker-passcode") !== passcode) return json({ error: "wrong passcode" }, 401);

    const id = new URL(req.url).pathname.replace(/^\/api\/img\/?/, "");
    if (id && !/^[a-f0-9-]{36}$/.test(id)) return json({ error: "not found" }, 404);
    const store = openStore();

    try {
      if (req.method === "POST" && !id) {
        const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!TYPES.includes(type)) return json({ error: "only photos can be uploaded" }, 415);
        const data = await req.arrayBuffer();
        if (!data.byteLength) return json({ error: "empty photo" }, 400);
        if (data.byteLength > MAX_BYTES) return json({ error: "photo is too big" }, 413);
        const newId = crypto.randomUUID();
        await store.set(newId, data, { metadata: { type, size: data.byteLength, at: Date.now() } });
        return json({ url: `/api/img/${newId}` });
      }

      if (req.method === "GET" && id) {
        const found = await store.getWithMetadata(id, { type: "arrayBuffer" });
        if (!found) return json({ error: "not found" }, 404);
        return new Response(found.data, {
          headers: {
            "content-type": found.metadata?.type || "image/jpeg",
            // a photo never changes once uploaded; "private" keeps shared caches from storing it
            "cache-control": "private, max-age=31536000, immutable",
          },
        });
      }

      if (req.method === "DELETE" && id) {
        await store.delete(id);
        return json({ ok: true });
      }

      return json({ error: "method not allowed" }, 405);
    } catch (e) {
      return json({ error: "photo storage error", detail: String(e) }, 502);
    }
  };
}

export default makeHandler(() => getStore({ name: "photos", consistency: "strong" }));

export const config = { path: ["/api/img", "/api/img/*"] };
