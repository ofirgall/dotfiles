import { test, expect } from "bun:test";
import { searchArgs, refreshArgs, parseSessions, parseTotal, allArgs, facets, accountLabel, sessionAccount, shortDirectories, cycle, ago, turns, terms, hits, parseModes, plan } from "../model.js";

const cswap = (id) => ({ id, agent: "claude", directory: "/w/app", account: "me@x.io", resume_command: ["cswap", "run", "me@x.io", "--", "--resume", id] });

test("search arguments carry the query, account, agent and page", () => {
  expect(searchArgs("")).toEqual(["--json", "--no-refresh", "--limit", "150"]);
  expect(searchArgs(" api bug ", { account: "me@x.io", agent: "codex", offset: 3, limit: 1, snippet: true })).toEqual([
    "--json", "--no-refresh", "--limit", "1", "--offset", "3", "--agent", "codex", "--snippet", "api bug account:me@x.io",
  ]);
  expect(searchArgs("", { account: "default" }).at(-1)).toBe("account:default");
  expect(refreshArgs()).not.toContain("--no-refresh");
});

test("fr output parses; anything else is empty", () => {
  expect(parseSessions('{"sessions":[{"id":"a"}]}')).toEqual([{ id: "a" }]);
  expect(parseSessions("oops")).toEqual([]);
  expect(parseSessions('{"error":1}')).toEqual([]);
  expect(parseTotal('{"sessions":[],"meta":{"total":42}}')).toBe(42);
  expect(parseTotal("oops")).toBeNull();
  expect(allArgs()).toContain("--all");
});

test("facets, labels and cycling", () => {
  const f = facets([cswap("a"), { agent: "codex", account: "" }, { agent: "claude", account: "default" }]);
  expect(f).toEqual({ accounts: ["me@x.io", "default"], agents: ["claude", "codex"] });
  const g = facets([{ agent: "claude", account: "default", account_label: "me" }, { agent: "claude", account: "me@gmail.com", account_label: "me" }]);
  expect(g.accounts).toEqual(["me"]);
  expect(sessionAccount({ account: "default", account_label: "me" })).toBe("me");
  expect(sessionAccount({ account: "me@gmail.com" })).toBe("me");
  expect(sessionAccount({})).toBe("");
  expect(accountLabel("me@x.io")).toBe("me@x.io");
  expect(accountLabel("me@GMail.com")).toBe("me");
  expect(accountLabel("default")).toBe("default");
  expect(cycle(["a", "b"], null)).toBe("a");
  expect(cycle(["a", "b"], "b")).toBe(null);
  expect(cycle(["a", "b"], null, -1)).toBe("b");
  expect(cycle(["a"], "gone")).toBe("a");
});

test("ages", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  expect(ago("2026-12-07T11:59:40Z", now)).toBe("now");
  expect(ago("2026-12-07T11:15:00Z", now)).toBe("45m");
  expect(ago("2026-12-06T12:00:00Z", now)).toBe("1d");
  expect(ago("2026-10-01T12:00:00Z", now)).toBe("2mo");
  expect(ago("bad", now)).toBe("");
});

test("snippets split into turns; keywords are not highlighted", () => {
  expect(turns("...\n» fix it\nplease\n\n  done\n  ok\n\n**why**\n- a\n...")).toEqual([
    { role: "other", text: "..." },
    { role: "user", text: "fix it\nplease" },
    { role: "agent", text: "done\nok\n\n**why**\n- a" },
    { role: "other", text: "..." },
  ]);
  expect(terms("Foo account:me -dir:x bar")).toEqual(["foo", "bar"]);
  expect(hits("a Foo b foo", ["foo"])).toEqual([[2, 5], [8, 11]]);
  expect(hits("abc", [])).toEqual([]);
  expect(hits("foobar", ["foo", "foob"])).toEqual([[0, 4]]);
});

test("a running session is focused, not opened again", () => {
  const terminals = [{ address: "t9", labels: { "claude.transcript": "/p/-w-app/abc.jsonl" } }];
  expect(plan(cswap("abc"), { terminals })).toEqual({ focus: "t9" });
});

test("sidekick and unrecorded Claude sessions reopen under kv, bare ones as fr runs them", () => {
  const modes = parseModes("abc\tsidekick\nbare1\tbare\nbare1\tsidekick\n");
  expect(plan(cswap("abc"), { modes })).toEqual({ folder: "/w/app", argv: ["kv", "--ai", "--", "cswap", "me@x.io", "--resume", "abc"] });
  expect(plan(cswap("new"), { modes }).argv.slice(0, 3)).toEqual(["kv", "--ai", "--"]);
  expect(plan(cswap("bare1"), { modes }).argv).toEqual(cswap("bare1").resume_command);
  const env = { id: "e", directory: "/w", resume_command: ["env", "-u", "CLAUDE_CONFIG_DIR", "claude", "--resume", "e"] };
  expect(plan(env).argv).toEqual(["kv", "--ai", "--", "claude", "--resume", "e"]);
  const plain = { id: "p", directory: "/w", resume_command: ["claude", "--dangerously-skip-permissions", "--resume", "p"] };
  expect(plan(plain).argv).toEqual(["kv", "--ai", "--", "claude", "--dangerously-skip-permissions", "--resume", "p"]);
});

test("other agents keep fr's command; a missing folder opens in home", () => {
  const codex = { id: "c", agent: "codex", directory: "/gone", resume_command: ["codex", "resume", "c"] };
  expect(plan(codex, { folderExists: () => false, home: "/h" })).toEqual({ folder: "/h", argv: ["codex", "resume", "c"] });
  expect(plan({ resume_command: [] })).toBeNull();
});

test("directories show their last folder, with parents only while names collide", () => {
  const names = shortDirectories(["/h/w/a/api", "/h/w/b/api", "/h/w/c/web", "/x/a/api", "/b", "/r/b", "", "/h/w/c/web"], "/h");
  expect(names.get("/h/w/c/web")).toBe("web");
  expect(names.get("/h/w/b/api")).toBe("b/api");
  expect(names.get("/h/w/a/api")).toBe("w/a/api");
  expect(names.get("/x/a/api")).toBe("/x/a/api");
  expect(names.get("/b")).toBe("/b");
  expect(names.get("/r/b")).toBe("/r/b");
  expect(names.get("")).toBe("");
  expect(names.size).toBe(7);
});
