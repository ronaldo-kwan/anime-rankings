import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSiteData, writeSiteData } from "../src/builder/build";
import { createFsStore } from "../src/store";

/** Builds the whole site into outDir: the page, its bundled script, fonts, uPlot's CSS and the data files. */
export async function buildSite(root: string, outDir: string): Promise<void> {
  const out = resolve(outDir);
  if (out === resolve(root) || out === "/") throw new Error(`Refusing to build into ${out}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "assets"), { recursive: true });

  writeSiteData(buildSiteData(createFsStore(root).readAllSnapshots()), join(out, "data"));

  const site = join(root, "site");
  cpSync(join(site, "index.html"), join(out, "index.html"));
  cpSync(join(site, "style.css"), join(out, "style.css"));
  if (existsSync(join(site, "fonts"))) cpSync(join(site, "fonts"), join(out, "fonts"), { recursive: true });
  if (existsSync(join(site, "public"))) cpSync(join(site, "public"), out, { recursive: true });

  const result = await Bun.build({ entrypoints: [join(site, "src/app.ts")], outdir: join(out, "assets"), minify: true, target: "browser" });
  if (!result.success) throw new AggregateError(result.logs, "Bundling site/src/app.ts failed");

  // uPlot's CSS comes from this project's own install, whatever root is being built.
  cpSync(require.resolve("uplot/dist/uPlot.min.css"), join(out, "assets/uPlot.min.css"));
}

if (import.meta.main) {
  await buildSite(process.cwd(), "dist");
  console.log("Built dist/");
}
