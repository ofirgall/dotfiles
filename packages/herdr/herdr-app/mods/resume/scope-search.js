// A search limited to a card of the Chats list (resume's `scope` prop): fr's `dir:<repo>` query per repo
// (agent-model/fr.js scopeQueries, no date limit), the answers merged newest first, then only the sessions whose
// folder's repo is in the scope (inScope: `drift-tools` is not `drift`; worktrees are). No gpui, no host: the
// caller passes `run(args)` (fr on the card's machine) and `git(dir)` (that folder's git common dir, or null).
import { parseSessions, scopeQueries, inScope } from "./agent-model/fr.js";

/** `git` arguments that name a folder's repo (run in the folder; the Chats list uses the same). */
export const GIT_COMMON = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
const AT_ONCE = 6;
const clean = (dir) => String(dir ?? "").replace(/\/+$/, "");
const time = (s) => { const t = Date.parse(s?.timestamp); return Number.isNaN(t) ? 0 : t; };

/**
 * `repos`: a Map folder -> common dir | null, kept by the caller between searches.
 * Resolves { sessions, total, error, extra }: `extra` is scopeQueries' (repos not searched), `error` a sentence
 * when every query failed.
 * @param {{ run: (args: string[]) => Promise<{ code: number, stdout?: string, stderr?: string }>, git: (dir: string) => Promise<string | null>, scope: { repos: string[], names: string[] }, text: string, opts?: object, repos?: Map<string, string | null> }} a
 */
export async function scopedSearch({ run, git, scope, text, opts = {}, repos = new Map() }) {
  const { queries, extra } = scopeQueries(scope, text, opts);
  const answers = await Promise.all(queries.map((args) => run(args).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }))));
  const ok = answers.filter((r) => r.code === 0);
  if (queries.length && !ok.length) {
    const last = answers[answers.length - 1];
    return { sessions: [], total: null, extra, error: (last.stderr || last.stdout || `fr exited ${last.code}`).trim().split("\n").pop() };
  }
  const seen = new Set();
  const all = [];
  for (const r of ok) for (const s of parseSessions(r.stdout ?? "")) {
    const key = `${s.agent}:${s.id}`;
    if (!seen.has(key)) { seen.add(key); all.push(s); }
  }
  all.sort((a, b) => time(b) - time(a));
  const todo = [...new Set(all.map((s) => clean(s.directory)).filter((d) => d && !repos.has(d)))];
  for (let i = 0; i < todo.length; i += AT_ONCE) {
    await Promise.all(todo.slice(i, i + AT_ONCE).map(async (d) => { repos.set(d, await git(d).catch(() => null)); }));
  }
  const sessions = all.filter((s) => inScope(s, scope, (f) => repos.get(clean(f)) ?? null));
  return { sessions, total: sessions.length, error: null, extra };
}
