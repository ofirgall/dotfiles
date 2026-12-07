import { test, expect } from "bun:test";
import { runArgs } from "../commands.js";

test("runs in a bare zsh with ez defined, pointed at this window", () => {
  const a = runArgs("pick", { cwd: "/repo", appHome: "/h/it's" });
  expect(a.slice(0, 2)).toEqual(["run", "--json"]);
  expect(a).toContain("--rm");
  expect(a.slice(a.indexOf("--cwd"), a.indexOf("--cwd") + 2)).toEqual(["--cwd", "/repo"]);
  expect(a.slice(-3)).toEqual(["zsh", "-fc", "export HERDR_APP_HOME='/h/it'\\''s'; eval \"$(command ez init-shell zsh)\"; ez -a --on-enter herdr"]);
});

test("terminal commands target the focused terminal and need one", () => {
  expect(runArgs("scrollback", { appHome: "/h" })).toBeNull();
  expect(runArgs("scrollback", { appHome: "/h", terminal: "t7" }).at(-1)).toContain("hc read 't7' --lines 100000");
  expect(runArgs("explain", { appHome: "/h", terminal: "t7" }).at(-1)).toContain("hc get 't7' --json");
});

test("resume runs herdr-fr", () => {
  expect(runArgs("resume", { cwd: "/repo", appHome: "/h" }).at(-1)).toEndWith("; herdr-fr");
});

test("unknown commands and a missing cwd", () => {
  expect(runArgs("nope", { appHome: "/h" })).toBeNull();
  expect(runArgs("note", { appHome: "/h" })).not.toContain("--cwd");
});
