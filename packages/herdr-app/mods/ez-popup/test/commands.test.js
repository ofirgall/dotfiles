import { test, expect } from "bun:test";
import { runArgs } from "../commands.js";

test("runs ez in an interactive zsh pointed at this window", () => {
  const a = runArgs("pick", { cwd: "/repo", appHome: "/h/it's" });
  expect(a.slice(0, 2)).toEqual(["run", "--json"]);
  expect(a).toContain("--rm");
  expect(a.slice(a.indexOf("--cwd"), a.indexOf("--cwd") + 2)).toEqual(["--cwd", "/repo"]);
  expect(a.slice(-3)).toEqual(["zsh", "-ic", "export HERDR_APP_HOME='/h/it'\\''s'; ez -a --on-enter herdr"]);
});

test("unknown commands and a missing cwd", () => {
  expect(runArgs("nope", { appHome: "/h" })).toBeNull();
  expect(runArgs("note", { appHome: "/h" })).not.toContain("--cwd");
});
