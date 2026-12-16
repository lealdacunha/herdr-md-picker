// The markdown vault: its notes by name (one listing per open) and by content (ripgrep per query).

import { appHome, exec, home, readTextFile } from "herdr";

const DEFAULTS = { vault: "~/Notes", exclude: [] };
const expand = (p) => (p.startsWith("~/") ? `${home()}${p.slice(1)}` : p);
let config = DEFAULTS;

// config.json next to this file, read on every open.
export async function loadConfig() {
  const text = await readTextFile(`${appHome()}/mods/md-picker/config.json`).catch(() => null);
  let c = {};
  try { c = text ? JSON.parse(text) : {}; } catch (e) { throw new Error(`config.json: ${e.message}`); }
  config = { ...DEFAULTS, ...c };
  config.vault = expand(String(config.vault)).replace(/\/+$/, "");
  return config;
}
export const VAULT = () => config.vault;

// rg from PATH, else where Homebrew puts it (an app started from the Dock may not have Homebrew on PATH).
let rgPath = null;
async function rg(args, opts) {
  for (const bin of rgPath ? [rgPath] : ["rg", "/opt/homebrew/bin/rg", "/usr/local/bin/rg"]) {
    try {
      const r = await exec(bin, args, opts);
      rgPath = bin;
      return r;
    } catch {}
  }
  throw new Error("ripgrep (rg) not found");
}

const globs = () => ["-g", "*.md", "-g", "!.obsidian/**", "-g", "!.trash/**", ...config.exclude.flatMap((d) => ["-g", `!${d.replace(/\/+$/, "")}/**`])];

// Every note's path, relative to the vault.
export async function listNotes() {
  const r = await rg(["--files", ...globs(), "."], { cwd: config.vault, timeout: 15000 });
  if (r.code > 1) throw new Error(r.stderr.trim() || `rg exit ${r.code}`);
  return r.stdout.split("\n").filter(Boolean).map((p) => p.replace(/^\.\//, "")).sort();
}

// Each word of the query must be in the path, in order or not; the note's own name counts most.
export function matchNotes(notes, query, limit = 30) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = [];
  for (const path of notes) {
    const lower = path.toLowerCase();
    const name = lower.slice(lower.lastIndexOf("/") + 1);
    let score = 0;
    for (const w of words) {
      if (name.startsWith(w)) score += 4;
      else if (name.includes(w)) score += 3;
      else if (lower.includes(w)) score += 1;
      else { score = -1; break; }
    }
    if (score >= 0) scored.push({ path, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
  return scored.slice(0, limit).map((s) => s.path);
}

// Lines containing the query: [{file, line, text}], at most `limit`, a few per note.
export async function searchLines(query, limit = 50) {
  const r = await rg(["--null", "--line-number", "--no-heading", "--with-filename", "--smart-case", "--fixed-strings",
    "--max-count", "3", "--max-columns", "300", "--max-columns-preview", ...globs(), "--", query, "."], { cwd: config.vault, timeout: 15000 });
  if (r.code > 1) throw new Error(r.stderr.trim() || `rg exit ${r.code}`);
  const out = [];
  for (const row of r.stdout.split("\n")) {
    const nul = row.indexOf("\0");
    if (nul < 0) continue;
    const m = /^(\d+):(.*)$/.exec(row.slice(nul + 1));
    if (!m) continue;
    out.push({ file: row.slice(0, nul).replace(/^\.\//, ""), line: Number(m[1]), text: m[2].trim() });
    if (out.length >= limit) break;
  }
  return out;
}
