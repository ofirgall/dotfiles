import { test, expect } from "bun:test";
import { plan, ACTIONS } from "../actions.js";

const nvim = { address: "t1", program: { key: "nvim" } };
const zsh = { address: "t2", program: { key: "shell" } };

test("sends the key to neovim", () => {
  expect(plan("left", { terminal: "t1" }, [nvim, zsh])).toEqual({ send: "ctrl-h", terminal: "t1" });
  expect(plan("split_v", { terminal: "t1" }, [nvim])).toEqual({ send: "alt-e", terminal: "t1" });
});

test("runs the herdr command elsewhere", () => {
  expect(plan("left", { terminal: "t2" }, [nvim, zsh])).toEqual({ run: ACTIONS.left.run });
  expect(plan("zoom", null, [])).toEqual({ run: ["pane.zoom", {}] });
});

test("a shown terminal wins over the pane's own", () => {
  expect(plan("up", { terminal: "t2", shown: "t1" }, [nvim, zsh]).send).toBe("ctrl-k");
});

test("unknown commands plan nothing", () => {
  expect(plan("sideways", { terminal: "t1" }, [nvim])).toBeNull();
});

test("extrakto: ctrl-space to neovim, else the extrakto mod", () => {
  expect(plan("extrakto", { terminal: "t1" }, [nvim, zsh])).toEqual({ send: "ctrl-space", terminal: "t1" });
  expect(plan("extrakto", { terminal: "t2" }, [nvim, zsh])).toEqual({ run: ["extrakto.open", {}] });
});

test("an agent running in neovim (kv --ai) still gets the keys", () => {
  const ai = { address: "t3", program: { key: "claude" }, foreground: { argv: ["kv", "--ai", "--"] } };
  const bare = { address: "t4", program: { key: "claude" }, foreground: { argv: ["/usr/local/bin/claude"] } };
  expect(plan("left", { terminal: "t3" }, [ai])).toEqual({ send: "ctrl-h", terminal: "t3" });
  expect(plan("left", { terminal: "t4" }, [bare])).toEqual({ run: ACTIONS.left.run });
});
