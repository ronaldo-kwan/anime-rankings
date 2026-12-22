// The one page: both lists with a switch, title search, pages of 100 and the history modal.
// State lives in the URL (?list=…&page=…&q=…#anime-<id>) so links and the Back button work.
import type { AnimeDetail, ListPage, Meta } from "../../src/builder/build";
import { drawCharts } from "./charts";
import {
  dataUrl, displayTitles, escapeHtml, formatMembers, formatNumber, monthLabel, pageSlice, parseState, rowHtml,
  searchRows, staleLabel, stateToUrl, type ListParam, type ViewState,
} from "./lib";
import { startHeroArt } from "./hero-art";
import { startSmoothScroll } from "./smooth-scroll";

const NAMES: Record<ListParam, string> = { top: "Top Rated", popular: "Most Popular" };
const FILES: Record<ListParam, string> = { top: "data/top-rated.json", popular: "data/most-popular.json" };
const PAGE_OUT_MS = 330;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const moving = () => !reduce.matches;

let meta: Meta = { month: null, fetched_at: null };
const lists = new Map<ListParam, ListPage>();
let state: ViewState = parseState(location.search, location.hash);
let shownKey = "";
let pageTimer = 0;
let modalFromHere = false;
let modalFor: number | "bad" | null = null;
let chartCleanup: (() => void) | null = null;
let modalRequest = 0; // bumped on every open and close, so a slow fetch can't draw over a newer view
let lastRowFocus: number | null = null;
const scroller = startSmoothScroll(() => !$("veil").hidden);
startHeroArt($<HTMLCanvasElement>("hero-art"));

/** The URL for a state; defaults are left out, and a bare "?" is dropped. */
function href(v: ViewState): string {
  const u = stateToUrl(v);
  return location.pathname + (u === "?" ? "" : u.startsWith("?#") ? u.slice(1) : u);
}
function setUrl(next: ViewState, push: boolean) {
  state = next;
  if (push) history.pushState(null, "", href(next));
  else history.replaceState(null, "", href(next));
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(path, { cache: path.startsWith("data/meta.json") ? "no-store" : "default" });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

async function loadList(l: ListParam): Promise<ListPage | null> {
  if (!lists.has(l) && meta.fetched_at) {
    const p = await getJson<ListPage>(dataUrl(FILES[l], meta.fetched_at));
    if (p) lists.set(l, p);
  }
  return lists.get(l) ?? null;
}

function replayHeadline(text: string, animate: boolean) {
  const old = $("headline");
  const fresh = old.cloneNode() as HTMLElement;
  fresh.textContent = text;
  fresh.style.animationDelay = animate ? "0s" : old.style.animationDelay;
  old.replaceWith(fresh);
}

function renderChrome(animateHeadline: boolean) {
  const name = NAMES[state.list];
  replayHeadline(name, animateHeadline);
  document.title = `${name}: Anime Rankings`;
  $("switch").classList.toggle("pop", state.list === "popular");
  for (const b of $("switch").querySelectorAll<HTMLButtonElement>(".swbtn")) {
    b.setAttribute("aria-pressed", String(b.dataset.list === state.list));
  }
  const page = lists.get(state.list);
  $("vs").textContent = page?.compared_to ? `vs ${monthLabel(page.compared_to)}` : "vs last month";
}

type Mode = "enter" | "search" | "next" | "prev" | "none";

function setPager(page: number, pages: number) {
  const show = pages > 1;
  $("toppager").hidden = !show;
  $("pager").hidden = !show;
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-step]")) {
    b.disabled = b.dataset.step === "-1" ? page <= 1 : page >= pages;
  }
  const nums = $("pgnums");
  nums.innerHTML = "";
  for (let n = 1; n <= pages; n++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pg";
    b.textContent = String(n);
    b.dataset.page = String(n);
    b.setAttribute("aria-label", `Page ${n}, #${formatNumber((n - 1) * 100 + 1)} to #${formatNumber(n * 100)}`);
    if (n === page) b.setAttribute("aria-current", "page");
    nums.append(b);
  }
}

function renderRows(mode: Mode) {
  clearTimeout(pageTimer); // a pending page slide must not replay over a list switch or a search
  const list = lists.get(state.list);
  if (!list) { showListError(); return; }
  $("empty-clear").hidden = false;
  const found = searchRows(list.rows, state.q);
  const slice = pageSlice(found, state.page);
  if (slice.page !== state.page) setUrl({ ...state, page: slice.page }, false);

  const key = `${state.list}|${slice.page}|${slice.rows.map(r => r.id).join(",")}`;
  const changed = key !== shownKey;
  shownKey = key;
  const cls = !moving() ? "" :
    mode === "enter" ? "li-enter" :
    mode === "next" ? "li-in-r" :
    mode === "prev" ? "li-in-l" :
    mode === "search" && changed ? "li-srch" : "";
  const step = mode === "next" || mode === "prev" ? 18 : mode === "search" ? 30 : 40;
  const cap = mode === "next" || mode === "prev" ? 20 : 12;

  $("rows").innerHTML = slice.rows.map((r, i) =>
    `<li class="${cls}" style="animation-delay:${cls ? Math.min(i, cap) * step : 0}ms">${rowHtml(r, state.q)}</li>`).join("");

  const status = $("status");
  const empty = state.q !== "" && found.length === 0;
  if (state.q) {
    const n = found.length;
    status.textContent = `${formatNumber(n)} ${n === 1 ? "title matches" : "titles match"} “${state.q}” in ${NAMES[state.list]}` +
      (slice.pages > 1 ? ` · page ${slice.page} of ${slice.pages}` : "");
  } else {
    status.textContent = "";
  }
  $("empty").hidden = !empty;
  $("table").hidden = empty;
  $("empty-text").textContent = `Nothing called “${state.q}” in ${NAMES[state.list]}.`;
  for (const el of [status, $("empty")]) {
    el.classList.remove("srch");
    if (mode === "search" && changed && moving()) { void el.offsetWidth; el.classList.add("srch"); }
  }
  setPager(slice.page, slice.pages);
}

/** The chosen list's file couldn't be loaded: say so instead of leaving the other list's rows under its name. */
function showListError() {
  shownKey = "";
  $("rows").innerHTML = "";
  $("status").textContent = "";
  $("table").hidden = true;
  $("empty").hidden = false;
  $("empty-text").textContent = `${NAMES[state.list]} couldn't be loaded. Reload the page to try again.`;
  $("empty-clear").hidden = true;
  setPager(1, 1);
}

const listTop = () => $("listtop").getBoundingClientRect().top + scrollY - 24;

function goPage(n: number) {
  const list = lists.get(state.list);
  if (!list) return;
  const pages = pageSlice(searchRows(list.rows, state.q), n).pages;
  const to = Math.min(Math.max(1, n), pages);
  if (to === state.page) return;
  const dir: Mode = to > state.page ? "next" : "prev";
  setUrl({ ...state, page: to, anime: null }, true);
  animatePageChange(dir);
}

function animatePageChange(dir: "next" | "prev") {
  clearTimeout(pageTimer);
  const above = scrollY > listTop();
  if (!moving()) {
    renderRows("none");
    if (above) scrollTo(0, listTop());
    return;
  }
  for (const li of $("rows").children) {
    (li as HTMLElement).className = dir === "next" ? "li-out-l" : "li-out-r";
    (li as HTMLElement).style.animationDelay = "0ms";
  }
  if (above) scroller.glideTo(listTop());
  pageTimer = window.setTimeout(() => renderRows(dir), PAGE_OUT_MS);
}

async function switchList(l: ListParam) {
  if (l === state.list) return;
  setUrl({ ...state, list: l, page: 1, anime: null }, true);
  await loadList(l);
  renderChrome(true);
  renderRows("enter");
}

function setQuery(q: string) {
  setUrl({ ...state, q: q.trim(), page: 1 }, false);
  $("clear").hidden = q === "";
  renderRows("search");
}

// ── Modal ─────────────────────────────────────────────────────────────

function closeModalView() {
  chartCleanup?.();
  chartCleanup = null;
  $("veil").hidden = true;
  document.documentElement.classList.remove("modal-open");
  modalFor = null;
  modalRequest++;
  if (lastRowFocus !== null) {
    document.querySelector<HTMLElement>(`a.row[data-id="${lastRowFocus}"]`)?.focus({ preventScroll: true });
  }
}

function closeModal() {
  if (modalFromHere) {
    history.back();
  } else {
    setUrl({ ...state, anime: null }, false);
    closeModalView();
  }
}

function fillNotFound() {
  $("m-title").textContent = "Anime not found";
  $("m-asof").textContent = "";
  $("m-en").hidden = true;
  $("m-link-wrap").hidden = true;
  $("m-cover").innerHTML = "";
  $("m-stats").hidden = true;
  $("m-charts").hidden = true;
}

async function openModal(id: number | "bad") {
  if (modalFor === id) return;
  chartCleanup?.();
  chartCleanup = null;
  modalFor = id;
  const request = ++modalRequest;
  if (typeof id === "number") lastRowFocus = id;
  const veil = $("veil");
  veil.hidden = false;
  veil.scrollTop = 0;
  document.documentElement.classList.add("modal-open");
  $("m-title").textContent = "Loading…";
  $("m-stats").hidden = false;
  $("m-charts").hidden = false;
  $("m-link-wrap").hidden = false;
  $("sheet").focus({ preventScroll: true });

  const d = id === "bad" || !meta.fetched_at ? null : await getJson<AnimeDetail>(dataUrl(`data/anime/${id}.json`, meta.fetched_at));
  if (request !== modalRequest) return;
  if (!d) { fillNotFound(); return; }

  const t = displayTitles(d.title, d.title_en);
  $("m-title").textContent = t.main;
  $("m-en").textContent = t.sub ?? "";
  $("m-en").hidden = t.sub === null;
  $("m-asof").textContent = (meta.month && staleLabel(d.latest.month, meta.month)) ?? `As of ${monthLabel(d.latest.month)}`;
  const link = $<HTMLAnchorElement>("m-link");
  link.href = `https://myanimelist.net/anime/${d.id}`;
  $("m-cover").innerHTML = d.picture ? `<img src="${escapeHtml(d.picture)}" alt="" width="88" height="124">` : "";
  const img = $("m-cover").querySelector("img");
  img?.addEventListener("error", () => img.remove());
  $("m-rank").textContent = d.latest.rank === null ? "n/a" : `#${formatNumber(d.latest.rank)}`;
  $("m-pop").textContent = d.latest.popularity === null ? "n/a" : `#${formatNumber(d.latest.popularity)}`;
  $("m-score").textContent = d.latest.mean === null ? "n/a" : d.latest.mean.toFixed(2);
  $("m-members").textContent = formatMembers(d.latest.members);
  // Restart the sheet's entrance for each anime.
  for (const el of $("sheet").querySelectorAll<HTMLElement>(".rise")) { el.style.animation = "none"; void el.offsetWidth; el.style.animation = ""; }
  chartCleanup = drawCharts($("m-charts"), d);
}

// ── URL changes (Back/Forward, clicked #anime links) ─────────────────

async function syncFromUrl(fromNavigation: boolean) {
  const next = parseState(location.search, location.hash);
  const prev = state;
  state = next;
  $<HTMLInputElement>("title-search").value = next.q;
  $("clear").hidden = next.q === "";
  if (next.list !== prev.list) {
    await loadList(next.list);
    renderChrome(true);
    renderRows("enter");
  } else if (next.q !== prev.q) {
    renderRows("search");
  } else if (next.page !== prev.page) {
    animatePageChange(next.page > prev.page ? "next" : "prev");
  }
  if (next.anime !== null) {
    if (fromNavigation && prev.anime === null) modalFromHere = true;
    await openModal(next.anime);
  } else if (modalFor !== null) {
    modalFromHere = false;
    closeModalView();
  }
}

// ── Wiring ───────────────────────────────────────────────────────────

function wire() {
  $("switch").addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".swbtn");
    if (b?.dataset.list) void switchList(b.dataset.list as ListParam);
  });
  document.addEventListener("click", e => {
    const t = e.target as HTMLElement;
    const step = t.closest<HTMLButtonElement>("[data-step]");
    if (step) { goPage(state.page + Number(step.dataset.step)); return; }
    const pg = t.closest<HTMLButtonElement>(".pg");
    if (pg?.dataset.page) goPage(Number(pg.dataset.page));
  });
  const input = $<HTMLInputElement>("title-search");
  input.addEventListener("input", () => setQuery(input.value));
  input.addEventListener("keydown", e => { if (e.key === "Escape" && input.value) { input.value = ""; setQuery(""); } });
  const clear = () => { input.value = ""; setQuery(""); input.focus(); };
  $("clear").addEventListener("click", clear);
  $("empty-clear").addEventListener("click", clear);

  $("m-close").addEventListener("click", closeModal);
  $("veil").addEventListener("click", e => { if (e.target === $("veil")) closeModal(); });
  document.addEventListener("keydown", e => {
    if ($("veil").hidden) return;
    if (e.key === "Escape") { e.preventDefault(); closeModal(); return; }
    if (e.key === "Tab") {
      const focusable = [...$("sheet").querySelectorAll<HTMLElement>("a[href], button")].filter(el => el.offsetParent !== null);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === $("sheet"))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener("popstate", () => void syncFromUrl(true));
}

function updatedLabel(iso: string): string {
  const d = new Date(iso);
  return `Updated ${d.getUTCDate()} ${monthLabel(iso.slice(0, 7))}`;
}

async function start() {
  wire();
  meta = (await getJson<Meta>("data/meta.json")) ?? { month: null, fetched_at: null };
  if (!meta.month || !meta.fetched_at) {
    for (const id of ["switch", "listtop", "table", "pager"]) $(id).hidden = true;
    $("nodata").hidden = false;
    $("updated").textContent = "";
    return;
  }
  $("updated").textContent = updatedLabel(meta.fetched_at);
  $<HTMLInputElement>("title-search").value = state.q;
  $("clear").hidden = state.q === "";
  await loadList(state.list);
  if (!lists.has(state.list)) {
    $("nodata").hidden = false;
    $("table").hidden = true;
    return;
  }
  renderChrome(false);
  renderRows("enter");
  if (state.anime !== null) await openModal(state.anime);
}

void start();
