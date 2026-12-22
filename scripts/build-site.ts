import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSiteData, writeSiteData } from "../src/builder/build";
import { renderPage, sitemap } from "../src/builder/page";
import { createFsStore } from "../src/store";

/** Builds the whole site into outDir: a page for each list, the sitemap, their bundled script, fonts and the data files. */
export async function buildSite(root: string, outDir: string): Promise<void> {
  const out = resolve(outDir);
  if (out === resolve(root) || out === "/") throw new Error(`Refusing to build into ${out}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "assets"), { recursive: true });

  const data = buildSiteData(createFsStore(root).readAllSnapshots());
  writeSiteData(data, join(out, "data"));

  const site = join(root, "site");
  const template = readFileSync(join(site, "index.html"), "utf8");
  mkdirSync(join(out, "popular"));
  writeFileSync(join(out, "index.html"), renderPage(template, "top", data));
  writeFileSync(join(out, "popular/index.html"), renderPage(template, "popular", data));
  writeFileSync(join(out, "sitemap.xml"), sitemap(data));
  cpSync(join(site, "style.css"), join(out, "style.css"));
  if (existsSync(join(site, "fonts"))) cpSync(join(site, "fonts"), join(out, "fonts"), { recursive: true });
  if (existsSync(join(site, "public"))) cpSync(join(site, "public"), out, { recursive: true });

  const result = await Bun.build({ entrypoints: [join(site, "src/app.ts")], outdir: join(out, "assets"), minify: true, target: "browser" });
  if (!result.success) throw new AggregateError(result.logs, "Bundling site/src/app.ts failed");
}

if (import.meta.main) {
  await buildSite(process.cwd(), "dist");
  console.log("Built dist/");
}
