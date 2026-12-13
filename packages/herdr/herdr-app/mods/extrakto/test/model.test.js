import { test, expect } from "bun:test";
import { targets, runArgs, ended, insertion } from "../model.js";

const panes = [
  { tab: "a", terminal: "t1" },
  { tab: "a", terminal: "t2" },
  { tab: "a", terminal: null, mod: "x" },
  { tab: "b", terminal: "t3" },
];

test("reads the tab's terminals, the trigger last", () => {
  expect(targets({ tab: "a", terminal: "t2" }, panes)).toEqual({ trigger: "t2", read: ["t1", "t2"] });
  expect(targets({ tab: "a", terminal: "t2", shown: "t9" }, panes)).toEqual({ trigger: "t9", read: ["t1", "t9"] });
  expect(targets({ tab: "a", terminal: null }, panes)).toBeNull();
  expect(targets(null, panes)).toBeNull();
});

test("picker arguments per command", () => {
  const a = runArgs("open-url", { script: "/m/picker.py", read: ["t1", "t2"], result: "/tmp/r.json", cwd: "/w" });
  expect(a.slice(a.indexOf("--"))).toEqual(["--", "python3", "/m/picker.py", "--filter", "url", "--result", "/tmp/r.json", "t1", "t2"]);
  expect(a).toContain("--rm");
  expect(runArgs("open", { script: "s", read: ["t1"], result: "r" })).toContain("");
  expect(runArgs("nope", { script: "s", read: [], result: "r" })).toBeNull();
});

test("wait results", () => {
  expect(ended({ code: 0, stdout: '{"ended":true}' })).toBe(true);
  expect(ended({ code: 0, stdout: '{"ended":false,"reason":"timeout"}' })).toBe(false);
  expect(ended({ code: 3, stdout: "" })).toBe(true);
});

test("insertions", () => {
  expect(insertion('{"action":"insert","text":"a b"}')).toBe("a b");
  expect(insertion('{"action":"insert","text":""}')).toBeNull();
  expect(insertion(null)).toBeNull();
  expect(insertion("junk")).toBeNull();
});
