import { describe, expect, test } from "bun:test";
import { excerpt, reviewerList, ago, diffLine, titleWords, prState, threadGroups } from "../pr-peek.js";

describe("excerpt", () => {
  test("strips comments, images, fences and marks", () => {
    const md = "<!-- template -->\n## Summary\n\nAdds the **X** flag, see [docs](http://a.b/c) and `code`.\n![shot](http://i/x.png)\n\n```js\nconst a = 1;\n```\n\n\n\n- [x] done\n> quoted";
    expect(excerpt(md, 500)).toBe("Summary\n\nAdds the X flag, see docs and code.\n\ndone\nquoted");
  });
  test("starts with the text after a leading comment", () => {
    expect(excerpt("<!-- a\nmulti-line -->\nAdds the X flag", 100)).toBe("Adds the X flag");
  });
  test("cuts with an ellipsis", () => {
    expect(excerpt("abcdefghij", 5)).toBe("abcd…");
    expect(excerpt("abc", 5)).toBe("abc");
  });
  test("empty and non-strings", () => {
    expect(excerpt("", 10)).toBe("");
    expect(excerpt(null, 10)).toBe("");
    expect(excerpt("<!-- only -->", 10)).toBe("");
  });
});

describe("reviewerList", () => {
  test("merges, drops the author, dedupes and orders", () => {
    const pr = {
      author: "Me",
      reviewers: [
        { login: "a", state: "commented" }, { login: "b", state: "approved" },
        { login: "c", state: "changes" }, { login: "me", state: "commented" }, { login: "d", state: "dismissed" },
      ],
      requested: ["e", "a", "Me"],
    };
    expect(reviewerList(pr)).toEqual([
      { login: "c", state: "changes" }, { login: "b", state: "approved" },
      { login: "a", state: "commented" }, { login: "e", state: "pending" },
    ]);
  });
  test("missing data", () => {
    expect(reviewerList({})).toEqual([]);
    expect(reviewerList(null)).toEqual([]);
  });
});

describe("ago", () => {
  const now = Date.parse("2026-01-10T12:00:00Z");
  test("units", () => {
    expect(ago("2026-01-07T12:00:00Z", now)).toBe("3d");
    expect(ago("2026-01-10T10:00:00Z", now)).toBe("2h");
    expect(ago("2026-01-10T11:55:00Z", now)).toBe("5m");
    expect(ago("2026-01-10T11:59:50Z", now)).toBe("now");
  });
  test("unknown", () => {
    expect(ago(undefined, now)).toBeNull();
    expect(ago("nope", now)).toBeNull();
  });
});

describe("diffLine", () => {
  test("full, partial, absent", () => {
    expect(diffLine({ additions: 120, deletions: 30, files: 4 })).toBe("+120 −30 · 4 files");
    expect(diffLine({ additions: 1, deletions: 0, files: 1 })).toBe("+1 −0 · 1 file");
    expect(diffLine({ files: 2 })).toBe("2 files");
    expect(diffLine({})).toBeNull();
  });
});

test("titleWords marks ticket keys", () => {
  expect(titleWords("chore(DR-8639): scale  test")).toEqual([
    { text: "chore(DR-8639):", ticket: "DR-8639" }, { text: "scale", ticket: null }, { text: "test", ticket: null },
  ]);
  expect(titleWords(null)).toEqual([]);
});

test("prState", () => {
  expect(prState({ merged_at: "x", queued: "Q" })).toBe("merged");
  expect(prState({ state: "closed" })).toBe("closed");
  expect(prState({ queued: "QUEUED", draft: true })).toBe("queued");
  expect(prState({ draft: true })).toBe("draft");
  expect(prState({})).toBe("open");
});

describe("threadGroups", () => {
  test("null without per-thread facts", () => {
    expect(threadGroups({})).toBeNull();
  });
  test("people by count then name, bots together last", () => {
    const u = (author, bot = false) => ({ author, bot, body: author });
    const g = threadGroups({ unresolved: [u("zed"), u("cursor", true), u("amy"), u("zed"), u("gha", true), null] });
    expect(g.map((x) => [x.who, x.bot, x.items.length])).toEqual([["zed", false, 2], ["amy", false, 1], ["bot", true, 2]]);
  });
});
