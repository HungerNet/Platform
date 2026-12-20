#!/usr/bin/env node
/**
 * Copies logos and favicons from brand/ to the apps that serve them, as listed in
 * brand/sync.json. Apps cannot read brand/ at runtime, so each keeps its own copy.
 *
 *   pnpm brand:sync    copy every file that differs (and report what changed)
 *   pnpm brand:check   change nothing; exit 1 if any app copy differs from brand/
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const brand = join(root, "brand");
const check = process.argv.includes("--check");

const { copies } = JSON.parse(readFileSync(join(brand, "sync.json"), "utf8"));

/** Expand a folder entry into one [source, target] pair per file. */
function pairs({ from, to }) {
  const source = join(brand, from);
  if (!existsSync(source)) throw new Error(`brand/${from} does not exist`);
  if (from.endsWith("/")) {
    const files = readdirSync(source).filter((name) => statSync(join(source, name)).isFile());
    return to.flatMap((target) => files.map((name) => [join(source, name), join(root, target, name)]));
  }
  return to.map((target) => [source, join(root, target)]);
}

const same = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b));

let changed = 0;
let total = 0;
for (const entry of copies) {
  for (const [source, target] of pairs(entry)) {
    total += 1;
    if (same(source, target)) continue;
    changed += 1;
    const label = `${relative(root, source)} -> ${relative(root, target)}`.replaceAll("\\", "/");
    if (check) {
      console.log(`out of date: ${label}`);
    } else {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      console.log(`copied: ${label}`);
    }
  }
}

if (check && changed > 0) {
  console.error(`\n${changed} of ${total} brand files differ. Run \`pnpm brand:sync\`.`);
  process.exit(1);
}
console.log(changed === 0 ? `All ${total} brand files are up to date.` : `\nUpdated ${changed} of ${total} files.`);
