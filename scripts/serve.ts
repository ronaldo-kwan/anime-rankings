// Local preview of dist/ at http://localhost:4173 (run `bun run build` first).
import { join, normalize, resolve } from "node:path";

const root = resolve(import.meta.dir, "..", "dist");
const server = Bun.serve({
  port: 4173,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const file = resolve(join(root, normalize(path.endsWith("/") ? path + "index.html" : path)));
    if (!file.startsWith(root)) return new Response("Forbidden", { status: 403 });
    const f = Bun.file(file);
    return (await f.exists()) ? new Response(f) : new Response("Not found", { status: 404 });
  },
});
console.log(`Serving dist/ at ${server.url}`);
