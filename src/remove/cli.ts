import { createFsStore } from "../store";
import { parseIds, removeIds } from "./remove";

export function main(env: Record<string, string | undefined>, root: string, log: (s: string) => void): number {
  try {
    const ids = removeIds(parseIds(env.IDS ?? ""), createFsStore(root));
    log(`Removed ${ids.join(", ")}`);
    return 0;
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (import.meta.main) process.exit(main(process.env, process.cwd(), s => console.log(s)));
