// Chats mode, view side of agent-model/conversations.js: what a card header says, how a row looks,
// the facts of the hover card, the actions a row offers, the ctrl+N order. Pure (no gpui, no host).

import { cardStrip } from "./agent-model/conversations.js";

/** The machine name of this computer in the Chats model (build() wants a string name). */
export const LOCAL = "this computer";
/** The machine a model name stands for in the app's APIs (`exec({on})`, `machine`): null for this computer. */
export const onOf = (name) => (name === LOCAL ? null : name);
/** The model name of an app machine (null: this computer). */
export const nameOf = (machine) => machine ?? LOCAL;

/**
 * The props of the New space dialog in chat mode (mods/new-space `mode: "chat"`): the project preselected from `folder`
 * (a focused chat's folder, or a card's repo) on `machine` (a model name; "" is this computer); neither: the dialog's own defaults.
 */
export function newChatProps({ folder, machine } = {}) {
  return { mode: "chat", ...(folder ? { folder } : {}), ...(folder && machine !== undefined ? { machine: onOf(machine) ?? "" } : {}) };
}

/** The props of the chat search (mods/resume) opened from a card's search button: its scope and its machine ("" is this computer). */
export const cardSearchProps = (card) => ({ scope: card.scope, machine: onOf(card.machine) ?? "" });

/** The terminals of one machine: this computer's have a bare address, a remote's `<machine>/<id>`. */
export const terminalsOf = (all, name) => all.filter((t) => (name === LOCAL ? !String(t.address).includes("/") : String(t.address).startsWith(`${name}/`)));

/** The small tag after a card's name: repo, mine (a group of the person's), pins, fr (archived: only history), offline. */
export function kindTag(card) {
  if (card.offline) return "offline";
  return { repo: "repo", group: "mine", pinned: "pins", archived: "fr" }[card.kind] ?? "";
}

/** "2 running · 3 closed" (a folded card's header); Archived: "3 archived". */
export function foldedText(card) {
  const { running, closed, total } = card.counts;
  if (card.kind === "archived") return `${total} archived`;
  const parts = [];
  if (running) parts.push(`${running} running`);
  if (closed) parts.push(`${closed} closed`);
  return parts.length ? parts.join(" · ") : "empty";
}

/** The ctrl+N number as drawn: 1..9, then 0 for the tenth. */
export const numberLabel = (n) => (n == null ? "" : String(n % 10));

/** How a chat row looks: a filled mark in its status colour and a number when running, a hollow dimmed one without a number when closed; an offline one is greyed. */
export function rowLook(row) {
  const running = row.running && !row.offline;
  return {
    mark: row.running ? "filled" : "hollow",
    status: row.running ? row.status : null,
    dim: !row.running || row.offline,
    grey: row.offline,
    number: running ? numberLabel(row.number) : "",
    fork: row.forkOf != null,
  };
}

/** The addresses in ctrl+N order (index: number -> row), for `setAgentOrder`. */
export function agentOrder(index) {
  return [...index.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r.terminal).filter(Boolean);
}

/** The terminal ctrl+`n` (1..10) focuses, or null. */
export const terminalFor = (index, n) => index.get(n)?.terminal ?? null;

/** What a hover card of row `row` shows. `terminal`: the running terminal's record (status time, model), `places`:
 *  { spaceName, tabName } of its pane, `branch`: its folder's git branch. Absent facts are null. */
export function hoverFacts(row, { terminal = null, places = null, branch = null, now = Date.now(), parent = null } = {}) {
  const session = row.session ?? {};
  return {
    title: row.title,
    number: row.running && !row.offline ? numberLabel(row.number) : null,
    status: row.running ? row.status : null,
    since: row.running && terminal?.since ? terminal.since : null,
    machine: row.machine,
    place: row.running ? (places ? [places.spaceName, places.tabName].filter(Boolean).join(" · ") || null : null) : "not running",
    branch,
    folder: row.folder || null,
    model: session.model ?? terminal?.model ?? null,
    messages: row.messages || null,
    fork: parent,
    last: session.timestamp ?? (row.at ? new Date(row.at).toISOString() : null),
    now,
    agent: row.agent,
    account: row.account || null,
  };
}

/**
 * The actions a row offers (hover card and menu), in order: [{ id, label }].
 * Open or Resume first (not offline), Pin, Rename, Move…, Archive (Unarchive for an archived row).
 * A row with no session (terminal-keyed) can only be opened; an offline machine's gives none.
 */
export function actionsOf(row) {
  if (row.offline) return [];
  const open = { id: row.running ? "open" : "resume", label: row.running ? "Open" : "Resume" };
  if (!row.organisable) return [open];
  return [
    open,
    { id: row.pinned != null ? "unpin" : "pin", label: row.pinned != null ? "Unpin" : "Pin" },
    { id: "rename", label: "Rename" },
    { id: "move", label: "Move…" },
    row.archived != null && !row.running ? { id: "unarchive", label: "Unarchive" } : { id: "archive", label: "Archive" },
  ];
}

/** Whether archiving `row` must ask first: its agent is working or blocked. */
export const needsConfirm = (row) => row.running && (row.status === "working" || row.status === "blocked");

/** A card's actions for its menu: [{ id, label }]. `kind`: pinned | repo | group | archived. */
export function cardActions(card) {
  if (card.offline || card.kind === "pinned" || card.kind === "archived") return [{ id: "new-group", label: "New group" }];
  const out = [{ id: "new-group", label: "New group" }, { id: "rename", label: "Rename" }, { id: card.minimized ? "restore" : "minimize", label: card.minimized ? "Restore" : "Minimize" }];
  out.push({ id: "move-up", label: "Move up" }, { id: "move-down", label: "Move down" });
  if (card.kind === "group") out.push({ id: "delete", label: "Delete" });
  return out;
}

/**
 * The card strip as published (`tree-sidebar.card-strip`): conversations.js cardStrip() plus `terminal` (the focused terminal
 * it was computed for, so a reader can tell a stale value) and `focus` (the id of the chat holding that terminal, found by
 * either address of a chat on two). Null when the terminal runs no listed chat.
 */
export function stripFor(cards, focusedTerminal) {
  const s = cardStrip(cards, focusedTerminal);
  if (!s) return null;
  const at = String(focusedTerminal);
  const ids = new Set(s.chats.map((c) => c.id));
  let focus = null;
  for (const c of cards ?? []) for (const r of c.rows) if (r.kind === "chat" && r.running && ids.has(r.id) && (r.terminal === at || r.terminals?.includes(at))) focus = r.id;
  return { ...s, terminal: at, focus };
}
