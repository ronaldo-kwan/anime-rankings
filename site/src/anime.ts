// One anime's own page. The build writes everything but the charts, which are drawn from the data in the page.
import type { AnimeDetail } from "../../src/builder/build";
import { drawCharts } from "./charts";
import { startSmoothScroll } from "./smooth-scroll";

startSmoothScroll(() => false);
drawCharts(document.getElementById("charts")!, JSON.parse(document.getElementById("anime-data")!.textContent!) as AnimeDetail);
const cover = document.querySelector<HTMLImageElement>(".a-cover img");
if (cover?.complete && cover.naturalWidth === 0) cover.remove();
cover?.addEventListener("error", () => cover.remove());
