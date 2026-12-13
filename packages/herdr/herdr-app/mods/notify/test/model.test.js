import { test, expect } from "bun:test";
import { sentinel, parseDone, titleFor, body, poll } from "../model.js";

test("sentinels are per local terminal", () => {
  expect(sentinel("/h", "t7")).toBe("/h/.local/state/herdr-notify/hc-t7.watch");
  expect(sentinel("/h", "vps/t7")).toBeNull();
  expect(sentinel("/h", null)).toBeNull();
});

test("done label parses seq and exit status", () => {
  expect(parseDone("1700-42:0")).toEqual({ seq: "1700-42", status: "0" });
  expect(parseDone("1700:130")).toEqual({ seq: "1700", status: "130" });
  expect(parseDone("")).toBeNull();
  expect(parseDone(undefined)).toBeNull();
});

test("title is space|tab", () => {
  const panes = [{ terminal: "t7", tab: "tb2" }];
  const spaces = [{ name: "drift", tabs: [{ id: "tb1", name: "1" }, { id: "tb2", name: "build" }] }];
  expect(titleFor("t7", panes, spaces)).toBe("drift|build");
  expect(titleFor("t9", panes, spaces)).toBe("herdr|t9");
  expect(body("make", "0")).toBe("make finished (exit 0)");
  expect(body("", "1")).toBe("finished (exit 1)");
});

test("poll finds finished commands and keeps the rest", () => {
  const terms = [
    { address: "t1", state: "live", labels: { "notify.done": "5:0", "notify.cmd": "make" } },
    { address: "t2", state: "live", labels: {} },
    { address: "t3", state: "finished", labels: {} },
  ];
  const r = poll(["t1", "t2", "t3"], terms);
  expect(r.done).toEqual([{ terminal: "t1", status: "0", cmd: "make" }]);
  expect(r.gone).toEqual(["t3"]);
  expect(r.watched).toEqual(["t2"]);
});

test("a vanished terminal is dropped only after the grace polls", () => {
  const live = [{ address: "t2", state: "live", labels: {} }];
  let r = poll(["t1"], live, {}, 2);
  expect(r.watched).toEqual(["t1"]);
  r = poll(r.watched, live, r.missing, 2);
  expect(r.gone).toEqual(["t1"]);
  // An empty list (still loading) never counts.
  r = poll(["t1"], [], { t1: 1 }, 2);
  expect(r.watched).toEqual(["t1"]);
});
