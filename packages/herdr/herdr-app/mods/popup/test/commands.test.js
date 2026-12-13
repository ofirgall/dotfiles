import { test, expect } from "bun:test";
import { runArgs, backgroundArgs } from "../commands.js";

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

test("Windows runs in pwsh with ez from `ez init-shell pwsh` (no zsh there)", () => {
  const a = runArgs("pick", { cwd: "C:\\repo", appHome: "C:\\h\\it's", platform: "windows" });
  expect(a.slice(a.indexOf("--cwd"), a.indexOf("--cwd") + 2)).toEqual(["--cwd", "C:\\repo"]);
  expect(a.slice(-5, -1)).toEqual(["pwsh", "-NoProfile", "-NoLogo", "-Command"]);
  expect(a.at(-1)).toBe("$env:HERDR_APP_HOME = 'C:\\h\\it''s'; ez init-shell pwsh | Out-String | Invoke-Expression; ez -a --on-enter herdr");
  expect(a).not.toContain("zsh");
  for (const name of ["explain", "read", "scrollback"]) {
    const s = runArgs(name, { appHome: "/h", terminal: "t7", platform: "windows" }).at(-1);
    expect(s).toContain("hc ");
    expect(s).not.toMatch(/pbcopy|mktemp|\/tmp/);
  }
});

test("the background reload runs in zsh, or pwsh on Windows", () => {
  expect(backgroundArgs("reload", { platform: "macos" })[0]).toBe("zsh");
  const [program, args] = backgroundArgs("reload", { platform: "windows" });
  expect(program).toBe("pwsh");
  expect(args.at(-1)).toContain("dots apply herdr-app --files-only --yes");
  expect(backgroundArgs("nope", {})).toBeNull();
});

test("unknown commands and a missing cwd", () => {
  expect(runArgs("nope", { appHome: "/h" })).toBeNull();
  expect(runArgs("note", { appHome: "/h" })).not.toContain("--cwd");
});
