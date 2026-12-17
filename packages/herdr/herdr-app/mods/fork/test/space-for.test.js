import { describe as group, expect, test } from "bun:test";
import { spaceFor } from "../space-for.js";

group("spaceFor", () => {
  const spaces = [{ id: "a" }, { id: "b" }, { id: "r", machine: "box" }];
  const pane = (space, cwd) => ({ space, cwd });
  test("a space with a pane in the folder itself wins over one with a pane under it", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("a", "/h/dotfiles/sub"), pane("b", "/h/dotfiles")], "/h")).toBe("b");
  });
  test("a pane under the folder, then a pane above it, but never home", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("b", "/h/dotfiles/x")], "/h")).toBe("b");
    expect(spaceFor("/h/dotfiles/x", spaces, [pane("a", "/h/dotfiles")], "/h")).toBe("a");
    expect(spaceFor("/h/dotfiles", spaces, [pane("a", "/h")], "/h")).toBeNull();
  });
  test("a pane belongs to the space holding its tab", () => {
    expect(spaceFor("/h/dotfiles", [{ id: "a", tabs: [{ id: "t1" }] }, { id: "b", tabs: [{ id: "t2" }] }], [{ tab: "t2", cwd: "/h/dotfiles" }], "/h")).toBe("b");
  });
  test("remote spaces and unrelated folders don't count", () => {
    expect(spaceFor("/h/dotfiles", spaces, [pane("r", "/h/dotfiles"), pane("a", "/h/other")], "/h")).toBeNull();
    expect(spaceFor("/h/dotfiles-old", spaces, [pane("a", "/h/dotfiles")], "/h")).toBeNull();
  });
});
