import { test, expect } from "bun:test";
import { slugFromRemote, dedupe } from "../repos.js";

test("github remotes in every form resolve", () => {
  for (const u of [
    "git@github.com:octo/web.git",
    "git@github.com:octo/web",
    "ssh://git@github.com/octo/web.git",
    "ssh://git@github.com:22/octo/web.git",
    "https://github.com/octo/web",
    "https://github.com/octo/web.git/",
    "http://github.com/octo/web.git",
    "git://github.com/octo/web.git",
    "https://user@github.com/octo/web.git",
    "  https://github.com/octo/web.git\n",
  ]) expect(slugFromRemote(u)).toBe("octo/web");
  expect(slugFromRemote("git@github.com:octo/web.js.git")).toBe("octo/web.js");
});

test("non github or malformed remotes are null", () => {
  for (const u of [
    "git@gitlab.com:octo/web.git", "https://github.com/octo", "https://github.com/",
    "https://github.com/octo/we b", "/local/path", "", null, undefined,
  ]) expect(slugFromRemote(u)).toBeNull();
});

test("two worktrees of one repo poll once", () => {
  const slugs = ["git@github.com:o/r.git", "https://github.com/O/R", "/x", "https://github.com/o/other"].map(slugFromRemote);
  expect(dedupe(slugs)).toEqual(["o/r", "o/other"]);
});
