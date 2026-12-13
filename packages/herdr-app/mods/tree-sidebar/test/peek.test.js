import { describe, expect, test } from "bun:test";
import { parsePeek, tokens, modelName, tilde, plain, tailCommand } from "../peek.js";

const j = (o) => JSON.stringify(o);
const lines = (...xs) => xs.map(j).join("\n") + "\n";

describe("parsePeek", () => {
  test("title, prompt, reply, model, context, place", () => {
    const out = parsePeek(lines(
      { type: "ai-title", aiTitle: "Auto title" },
      { type: "user", message: { content: "fix the bug" }, cwd: "/r", gitBranch: "main", timestamp: "2026-01-01T00:00:00Z" },
      { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "tool_use" }], usage: { input_tokens: 2, cache_read_input_tokens: 1000 } } },
      { type: "user", message: { content: [{ type: "tool_result", content: "x" }] }, toolUseResult: {} },
      { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "text", text: "Fixed it." }], usage: { input_tokens: 3, cache_creation_input_tokens: 10, cache_read_input_tokens: 2000 } }, cwd: "/r/wt", gitBranch: "feat", timestamp: "2026-01-01T00:01:00Z" },
      { type: "user", isMeta: true, message: { content: "<system-reminder>x</system-reminder>" } },
    ), true);
    expect(out).toMatchObject({ title: "Auto title", prompt: "fix the bug", reply: "Fixed it.", model: "claude-opus-5-5", context: 2013, cwd: "/r/wt", branch: "feat", recap: null });
  });

  test("a custom title wins, and the first (cut) line is skipped", () => {
    const out = parsePeek('{"type":"custom-ti\n' + lines({ type: "custom-title", customTitle: "Mine" }, { type: "ai-title", aiTitle: "Auto" }));
    expect(out.title).toBe("Mine");
  });

  test("a recap newer than the reply shows, an older one does not", () => {
    const reply = { type: "assistant", message: { content: [{ type: "text", text: "done" }] }, timestamp: "2026-01-01T00:01:00Z" };
    const recap = (ts) => ({ type: "system", subtype: "away_summary", content: "We did X.", timestamp: ts });
    expect(parsePeek(lines(reply, recap("2026-01-01T00:05:00Z")), true).recap).toBe("We did X.");
    expect(parsePeek(lines(recap("2026-01-01T00:00:00Z"), reply), true).recap).toBe(null);
  });

  test("falls back to last-prompt when no typed prompt is in the tail", () => {
    expect(parsePeek(lines({ type: "last-prompt", lastPrompt: "hello…" }), true).prompt).toBe("hello…");
  });
});

test("helpers", () => {
  expect(tokens(203456)).toBe("203k");
  expect(tokens(1_200_000)).toBe("1.2M");
  expect(tokens(0)).toBe(null);
  expect(modelName("claude-opus-5-5")).toBe("opus 5.5");
  expect(modelName("gpt-5")).toBe("gpt-5");
  expect(tilde("/Users/me/x", "/Users/me")).toBe("~/x");
  expect(plain("## Head\n\n- **bold** [link](http://x)\n```js\ncode\n```")).toBe("Head\nbold link");
  expect(plain("Runs:\n| Run | Result |\n|---|:-:|\n| Dec 9 | 0 recs |")).toBe("Runs:\nRun · Result\nDec 9 · 0 recs");
  const [cmd, args] = tailCommand("/root/projects/old/s1.jsonl");
  expect(cmd).toBe("sh");
  expect(args.slice(2)).toEqual(["sh", "/root/projects/old/s1.jsonl", "/root/projects", "s1.jsonl", "524288"]);
});
