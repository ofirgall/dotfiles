import { test, expect } from "bun:test";
import { poll } from "../model.js";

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
