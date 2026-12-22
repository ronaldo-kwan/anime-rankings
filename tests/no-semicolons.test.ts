import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";

// The owner's writing rule: no semicolons in writing (docs, comments, messages, test names, page text).
// Code that needs them keeps them. Titles like Steins;Gate are fine too, as no space follows theirs.
const SEMI = String.fromCharCode(59);
const IN_WRITING = new RegExp(`${SEMI}(?=\\s|$|["'\`)*])`);
const ENTITY = new RegExp(`&(#\\d+|\\w+)${SEMI}`, "g");
const COMMENT_OR_STRING = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:"'\w/])\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;
const blank = (s: string) => s.replace(/[^\n]/g, " ");

/** Keeps a file's writing and blanks out its code, so line numbers stay right. */
function writing(file: string, text: string): string {
  if (file.endsWith(".md")) {
    let fence: string | null = null; // the open block's language, "" for plain text
    return text.split("\n").map(l => {
      if (l.trimStart().startsWith("```")) { fence = fence === null ? l.trim().slice(3) : null; return ""; }
      if (fence === "") return l;
      return fence !== null ? (l.match(/(?<!:)\/\/.*|\/\*.*?\*\//)?.[0] ?? "") : l.replace(/`[^`]*`/g, blank);
    }).join("\n");
  }
  if (/\.(sh|yml)$/.test(file)) return text.replace(/(^|\s)#.*|"[^"\n]*"|[^\n]/gm, m => (m.length > 1 ? m : " "));
  let out = "", at = 0;
  for (const m of text.matchAll(COMMENT_OR_STRING)) {
    out += blank(text.slice(at, m.index)) + (m[0].includes("console.log(") ? blank(m[0]) : m[0]); // code used as test input
    at = m.index + m[0].length;
  }
  out += blank(text.slice(at));
  if (!file.endsWith(".html")) return out;
  const page = text.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/g, blank).split("\n");
  return out.split("\n").map((l, i) => `${l} ${page[i]}`).join("\n");
}

const found = (file: string, text: string) =>
  writing(file, text.replace(ENTITY, blank)).split("\n").flatMap((l, i) => (IN_WRITING.test(l) ? [`${i + 1}: ${l.trim().slice(0, 120)}`] : []));

test("the check finds semicolons in writing and leaves code alone", () => {
  const s = SEMI;
  expect(found("a.ts", `let a = 1${s} // one${s} two\nconst b = "Steins${s}Gate"${s}`)).toHaveLength(1);
  expect(found("a.ts", `say("one${s} two")${s}`)).toHaveLength(1);
  expect(found("a.md", `One${s} two\nuse \`a${s} b\`\n\`\`\`ts\nlet a = 1${s}\nlet b${s} // c${s} d\n\`\`\``)).toHaveLength(2);
  expect(found("a.sh", `if true${s} then echo "one${s} two"${s} fi`)).toHaveLength(1);
  expect(found("a.html", `<p style="a: b">Tom &amp${s} co</p>\n<p>One${s} two</p>`)).toHaveLength(1);
});

// Skipped: prototypes/ (sketches kept out of the repo) and this file, whose patterns the scan can't read.
const SKIP = /^(prototypes\/|tests\/no-semicolons\.test\.ts$)/;
const listed = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"]).stdout.toString();
for (const f of new Set(listed.split("\n").filter(f => /\.(md|ts|css|html|sh|yml)$/.test(f) && !SKIP.test(f)))) {
  test(`${f} has no semicolons in its writing`, () => {
    let text: string;
    try { text = readFileSync(f, "utf8"); } catch { return; } // listed but deleted in the working tree
    expect(found(f, text)).toEqual([]);
  });
}
