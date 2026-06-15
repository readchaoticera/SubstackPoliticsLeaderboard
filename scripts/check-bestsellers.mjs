#!/usr/bin/env node
/**
 * Cross-checks our committed leaderboard data against Substack's PAID
 * bestseller leaderboards (the /leaderboard/<cat>/paid pages) and reports any
 * bestsellers missing from our data.
 *
 * Run on a residential/office connection (Substack blocks datacenter IPs):
 *   node scripts/check-bestsellers.mjs
 */
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const API = "https://substack.com/api/v1";
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://substack.com/",
  Origin: "https://substack.com",
};
const CATS = [
  { slug: "us-politics", file: "us-politics.json", match: ["u.s. politics", "us politics"] },
  { slug: "news", file: "news.json", match: ["news"] },
];
const TYPE = process.argv[2] || "paid"; // try "paid"; fall back to "bestsellers" if needed
const TARGET = 100;

const norm = (u) =>
  String(u || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

async function getJSON(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${r.statusText} for ${url}`);
  return r.json();
}

async function catId(match) {
  const cats = await getJSON(`${API}/categories`);
  const list = Array.isArray(cats) ? cats : cats.categories || [];
  const hit = list.find((c) => match.includes(String(c.name || "").toLowerCase()));
  if (!hit) throw new Error(`no category for ${match}`);
  return hit.id ?? hit.categoryId;
}

async function fetchBestsellers(id) {
  const out = [];
  let page = 0;
  while (out.length < TARGET) {
    const data = await getJSON(`${API}/category/public/${id}/${TYPE}?page=${page}`);
    const pubs = Array.isArray(data) ? data : data.publications || [];
    if (!pubs.length) break;
    out.push(...pubs);
    const more = Array.isArray(data) ? pubs.length === 25 : data.more;
    if (!more) break;
    page += 1;
  }
  return out.slice(0, TARGET);
}

for (const c of CATS) {
  console.log(`\n===== ${c.slug} (type: ${TYPE}) =====`);
  try {
    const id = await catId(c.match);
    const best = await fetchBestsellers(id);
    const ours = JSON.parse(await readFile(resolve(__dirname, "..", "data", c.file), "utf8"));
    const have = new Set(ours.publications.map((p) => norm(p.url)));
    const name = (p) => (p.name || p.publicationName || "").trim();
    const url = (p) => p.base_url || p.hostname || (p.subdomain ? `${p.subdomain}.substack.com` : "") || p.custom_domain || "";
    const missing = best.filter((p) => !have.has(norm(url(p))));
    console.log(`bestsellers fetched: ${best.length} | already in our data: ${best.length - missing.length} | MISSING: ${missing.length}`);
    missing.forEach((p, i) => console.log(`  MISSING  ${name(p)}  —  ${url(p)}`));
  } catch (e) {
    console.error("  error:", e.message);
  }
}
