// Forking Claude chats. fork.tab[:<terminal>] (ctrl-b f, the agent menu's "Fork chat") and
// fork.split[:<terminal>] (ctrl-b shift-f, "Fork chat → split") fork that terminal's Claude
// session (default: the focused one) into a new tab of its space or a split beside it.
// fork.open:<transcript> (the hover card's lineage links) focuses the terminal running that
// session, else resumes it in a new space. fork.restart[:<terminal>] (F8, through nvim-aware)
// ends that terminal's Claude or Codex and resumes the same chat in its shell, in place. herdr-fork (the fork-msg skill) leaves
// fork-requests/<terminal>.json ({message, session, transcript}) and runs fork.tab:<terminal>.
// The fork's SessionStart hook (herdr-transcript.sh) records the lineage in claude-forks.tsv.
import { View, div } from "gpui-kit";
import { nextCommand, notify, run, focused, terminals, agents, panes, spaces, home, exec, hc, readTextFile, window } from "herdr";
import { randomUUID } from "crypto";
import { isSidekick, sessionFolder, parseProcEnv, inheritedEnv, forkArgv, resumeArgv, runningTerminal, sessionId, forkName, parseRequest, parseCommand, parseModes } from "./agent-model/fork.js";
import { spaceFor } from "./space-for.js";
import { runningAgent, resumeLine } from "./restart.js";

const state = () => `${home()}/.local/state/herdr-app`;
// Every step logs to herdr-app.log as "fork: …" (grep fork: ~/.config/herdr-app/herdr-app.log).
const log = (...a) => console.log("fork:", ...a);
const say = (body, level = "error") => { log(`notice (${level}): ${body}`); notify({ title: "Fork", body, level }); };
// An argv with inherited values hidden: they can be secrets (tokens, keys).
const shown = (argv) => (argv ?? []).map((x) => (/^[A-Za-z_][A-Za-z0-9_]*=/.test(x) && !/^(HERDR_|CLAUDE_CONFIG_DIR=)/.test(x) ? `${x.slice(0, x.indexOf("="))}=…` : x));

async function modes() {
  return parseModes(await readTextFile(`${state()}/claude-sessions.tsv`).catch(() => null));
}

// herdr-fork's request for this terminal, used once (rm: fs/promises unlink never settles in a mod).
async function takeRequest(address) {
  const path = `${state()}/fork-requests/${address}.json`;
  const text = await readTextFile(path).catch(() => null);
  if (text === null) { log(`no request file for ${address}`); return null; }
  log(`request file for ${address}: ${text}`);
  await exec("rm", ["-f", path], { timeout: 3000 }).catch(() => null);
  return parseRequest(text);
}

// The variables the parent's program runs with (its foreground process: claude, or kv's nvim),
// for the fork to take (inheritedEnv). [] when they can't be read: then the fork gets the app's
// environment and the account from the transcript, as a resumed chat does.
async function parentEnv(address) {
  try {
    const r = await hc(["get", address, "--json"]);
    const fg = r.code === 0 ? JSON.parse(r.stdout)?.foreground : null;
    if (!fg) log(`env: no foreground for ${address} (hc get exit ${r.code}${r.code ? `: ${r.stderr.trim()}` : ""})`);
    const all = fg ? await procEnv(fg) : [];
    const kept = inheritedEnv(all);
    log(`env: ${all.length} vars, ${kept.length} inherited`);
    return kept;
  } catch (e) {
    log(`env: ${e?.message ?? e}`);
    return [];
  }
}

// Every variable a foreground process ({pid, argv}, from hc get) runs with; [] when unreadable.
async function procEnv(fg) {
  const pid = Number(fg?.pid);
  if (!Number.isInteger(pid) || pid <= 0) return [];
  const linux = window()?.platform === "linux";
  const out = linux
    ? await exec("sh", ["-c", 'tr "\\0" "\\n" < "/proc/$1/environ"', "sh", String(pid)], { timeout: 3000 })
    : await exec("ps", ["-wwE", "-o", "command=", "-p", String(pid)], { timeout: 3000 });
  if (out.code !== 0) { log(`env: reading pid ${pid} failed (exit ${out.code}): ${out.stderr.trim()}`); return []; }
  const all = parseProcEnv(out.stdout, { argv: fg.argv ?? [], linux });
  log(`env: pid ${pid} (${(fg.argv ?? []).slice(0, 2).join(" ")}): ${all.length} vars${all.length ? "" : `, ps output starts ${JSON.stringify(out.stdout.slice(0, 160))}`}`);
  return all;
}

async function fork(verb, address, cx) {
  const f = focused();
  log(`${verb}: asked for ${address ?? "(focused)"}; focused ${JSON.stringify({ terminal: f?.terminal ?? null, shown: f?.shown ?? null, agent: f?.agent ?? null })}`);
  address = address ?? f?.shown ?? f?.terminal ?? null;
  const term = address ? terminals().find((t) => t.address === address) : null;
  log(`${verb}: terminal ${address} ${term ? `found, labels ${JSON.stringify(term.labels ?? {})}` : "not in terminals()"}`);
  const req = term && !address.includes("/") ? await takeRequest(address) : null;
  const transcript = req?.transcript ?? term?.labels?.["claude.transcript"];
  if (!transcript || address.includes("/")) return say("No Claude chat to fork here", "warning");
  const child = req?.session ?? randomUUID();
  const ms = await modes();
  const argv = forkArgv(transcript, { child, message: req?.message ?? null, modes: ms, home: home(), inherit: await parentEnv(address) });
  if (!argv) return say(`No session in ${transcript}`);
  log(`${verb}: transcript ${transcript}${req?.transcript ? " (from the request)" : " (from the label)"}, child ${child}`);
  const folder = sessionFolder(transcript, [term.labels["claude.cwd"], term.foreground?.cwd, term.cwd]) ?? undefined;
  log(`${verb}: folder ${folder} (claude.cwd ${term.labels["claude.cwd"] ?? "-"}, project ${transcript.split("/").at(-2)})`);
  const agent = agents().find((a) => a.address === address);
  const pane = agent?.pane ?? panes().find((p) => p.terminal === address)?.pane ?? null;
  if (verb === "split" && pane) {
    const args = { direction: "right", pane, argv, ...(folder ? { folder } : {}) };
    log(`pane.split ${JSON.stringify({ ...args, argv: shown(argv) })}`);
    log(`pane.split returned ${JSON.stringify(run("pane.split", args))}`);
  } else {
    if (verb === "split") log(`split: no pane for ${address} (agent ${agent ? "found" : "missing"}), opening a tab instead`);
    const space = agent?.space ?? null;
    const args = { ...(space ? { space } : {}), ...(folder ? { folder } : {}), name: forkName(agent?.tab_name), argv };
    log(`tab.new ${JSON.stringify({ ...args, argv: shown(argv) })}`);
    log(`tab.new returned ${JSON.stringify(run("tab.new", args))}`);
  }
  // A sidekick fork's message can't ride kv's arguments (split on spaces): type it into the fork.
  if (req?.message && isSidekick(sessionId(transcript), ms)) cx.spawn(async (cx) => typeMessage(child, req.message, cx));
}

// Types `message` into the fork once its claude runs: the terminal whose transcript label is the
// fork's (its SessionStart hook sets it), after a moment for its prompt to take input.
async function typeMessage(child, message, cx) {
  const sleep = (ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
  for (let i = 0; i < 60; i++) {
    const t = terminals().find((x) => String(x.labels?.["claude.transcript"] ?? "").endsWith(`/${child}.jsonl`));
    if (t) {
      await sleep(1500);
      log(`typing the message into ${t.address}`);
      run("terminal.send_text", { terminal: t.address, text: message });
      run("terminal.send_key", { terminal: t.address, keys: "enter" });
      return;
    }
    await sleep(500);
  }
  say(`The fork ${child} did not start within 30 s: its message was not sent`);
}

// The folder to resume the session from (its last folder in the transcript, walked up to its project's); null when gone.
async function lastFolder(transcript) {
  const r = await exec("tail", ["-c", "262144", transcript], { timeout: 5000 }).catch(() => null);
  const all = [...String(r?.stdout ?? "").matchAll(/"cwd":"((?:[^"\\]|\\.)*)"/g)];
  const found = all.length ? JSON.parse(`"${all.at(-1)[1]}"`) : null;
  const cwd = found ? sessionFolder(transcript, [found]) : null;
  if (!cwd) return null;
  const d = await exec("test", ["-d", cwd]).catch(() => ({ code: 1 }));
  return d.code === 0 ? cwd : null;
}

async function open(transcript) {
  const id = sessionId(transcript);
  if (!id) return say(`Not a Claude transcript: ${transcript}`);
  const running = runningTerminal(id, terminals());
  log(`open ${id}: ${running ? `running in ${running}, focusing` : "not running, resuming"}`);
  if (running) return run("agent.focus", { terminal: running });
  const argv = resumeArgv(transcript, { modes: await modes(), home: home() });
  const folder = (await lastFolder(transcript)) ?? home();
  // A space already working in its folder (dotfiles, say) gets it as a new tab; else a new space.
  const space = spaceFor(folder, spaces(), panes(), home());
  log(`open: space for ${folder}: ${space ?? "none, a new space"}`);
  if (space) {
    log(`tab.new ${JSON.stringify({ space, folder, argv })}`);
    log(`tab.new returned ${JSON.stringify(run("tab.new", { space, folder, argv }))}`);
    return;
  }
  log(`space.new ${JSON.stringify({ folder, argv })}`);
  log(`space.new returned ${JSON.stringify(run("space.new", { folder, argv }))}`);
}

// F8: end the terminal's agent (its process group: MCP servers and shells it started go too),
// wait for its shell to come back to the front, then type the resume line into it.
async function restart(address, cx) {
  const f = focused();
  address = address ?? f?.shown ?? f?.terminal ?? null;
  if (!address) return say("No terminal to restart", "warning");
  if (address.includes("/")) return say("Restarting an agent on another machine isn't supported yet", "warning");
  const get = async () => {
    const r = await hc(["get", address, "--json"]);
    return r.code === 0 ? JSON.parse(r.stdout) : null;
  };
  const sleep = (ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
  const t = await get();
  const programKey = terminals().find((x) => x.address === address)?.program?.key ?? null;
  const agent = runningAgent(t, programKey);
  log(`restart ${address}: session ${JSON.stringify(t?.session ?? null)}, foreground ${JSON.stringify(t?.foreground?.argv?.slice(0, 2) ?? null)}, program ${programKey} → ${agent ?? "nothing to restart"}`);
  if (!agent) return say("No running Claude or Codex chat to restart here", "warning");
  const fg = t.foreground;
  const transcript = t.labels?.["claude.transcript"] ?? null;
  const folder = agent === "claude"
    ? sessionFolder(transcript, [t.labels?.["claude.cwd"], fg.cwd, t.cwd])
    : fg.cwd ?? t.cwd ?? null;
  const codexHome = agent === "codex" ? ((await procEnv(fg)).find(([k]) => k === "CODEX_HOME")?.[1] ?? null) : null;
  const line = resumeLine(agent, { id: t.session.id, folder, transcript, codexHome, home: home() });
  log(`restart ${address}: will type ${line}`);

  const kill = async (sig) => {
    // The group when the agent leads its own (job control), else the process alone.
    const g = await exec("kill", [`-${sig}`, `-${fg.pid}`], { timeout: 3000 }).catch(() => ({ code: 1 }));
    if (g.code !== 0) await exec("kill", [`-${sig}`, String(fg.pid)], { timeout: 3000 }).catch(() => null);
  };
  await kill("TERM");
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const now = await get().catch(() => null);
    if (!now || now.state !== "live") return say(`${address} closed when its ${agent} ended: nothing to resume into`);
    if (now.foreground?.pid === now.pid) {
      log(`restart ${address}: shell is back after ${(i + 1) * 250} ms`);
      run("terminal.send_text", { terminal: address, text: line });
      run("terminal.send_key", { terminal: address, keys: "enter" });
      return;
    }
    if (i === 19) { log(`restart ${address}: ${agent} ignored SIGTERM for 5 s, sending SIGKILL`); await kill("KILL"); }
  }
  say(`${agent} in ${address} did not exit within 10 s: not restarted`);
}

async function command(name, cx) {
  log(`command "${name}"`);
  if (name === "restart" || name.startsWith("restart:")) return restart(name.slice("restart:".length) || null, cx);
  const c = parseCommand(name);
  if (!c) return console.warn(`fork: unknown command "${name}"`);
  if (c.verb === "open") return open(c.transcript);
  return fork(c.verb, c.terminal, cx);
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets commands.
export default class Fork extends View {
  init(_props, cx) {
    log("loaded, waiting for commands");
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
        try {
          await command(name, cx);
        } catch (e) {
          log(`${name} failed: ${e?.stack ?? e}`);
          say(`${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
