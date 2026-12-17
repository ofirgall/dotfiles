// The programs Herdr's agent features use (ez, fr): what they are for, their
// minimum versions, and how to find them on a machine. Pure: `exec` is passed in.
// `exec(cmd, args, opts)` resolves `{ stdout, code }` and may throw; `opts.on` names
// another machine (its core runs the command there, without a shell).

/** @typedef {{ stdout?: string, stderr?: string, code?: number }} ExecResult */
/** @typedef {(cmd: string, args: string[], opts?: any) => Promise<ExecResult>} Exec */
/** @typedef {"available" | "missing" | "too-old" | "broken"} ToolState */
/** @typedef {{ tool: string, state: ToolState, path: string | null, version: string | null, minimum: string, hint: string | null }} ToolResult */
/** @typedef {{ home: string, stateDir: string }} MachineEnv */
/** @typedef {string | ((on: string) => string | undefined | null)} HomeSource */

/**
 * The declared tools. Raising a minimum is a change to this table only.
 * @type {{ [tool: string]: { min: string, features: string[], install: string } }}
 */
export const TOOLS = {
  ez: {
    min: "1.0.0",
    features: ["project list", "new space from a project or branch", "worktree spaces", "background jobs"],
    install: "cargo install --git https://github.com/KoalaVim/ez-workspaces",
  },
  fr: {
    min: "2.17.0",
    features: ["past chat search", "resume a past chat"],
    install: "install fast-resume (fr)",
  },
};

const WHAT = {
  ez: "to create spaces from projects",
  fr: "to search and resume past chats",
};

/** @param {string} tool @param {ToolState} state @param {string | null} version */
function hintFor(tool, state, version) {
  if (state === "available") return null;
  const spec = TOOLS[tool];
  if (!spec) return null;
  const what = WHAT[tool] ? ` ${WHAT[tool]}` : "";
  if (state === "too-old") return `Update ${tool} to ${spec.min} or newer${what} (found ${version}): ${spec.install}`;
  if (state === "broken") return `${tool} runs but its version can't be read${what}; reinstall ${tool} ${spec.min} or newer: ${spec.install}`;
  return `Install ${tool}${what}: ${spec.install}`;
}

/**
 * `X.Y.Z` from `<tool> X.Y.Z` (the tool name is optional, a leading `v` and a
 * `-suffix` are allowed), else null.
 * @param {string} stdout
 * @param {string} [tool]
 * @returns {string | null}
 */
export function parseVersion(stdout, tool) {
  const name = tool ? tool.replace(/[^A-Za-z0-9_-]/g, "") : "";
  const re = new RegExp(`^\\s*${name ? name + "\\s+" : "(?:[A-Za-z][\\w-]*\\s+)?"}v?(\\d+\\.\\d+\\.\\d+)(?![\\d.])`, "m");
  const m = String(stdout ?? "").match(re);
  return m ? m[1] : null;
}

/** -1, 0 or 1 comparing `X.Y.Z` strings numerically; an unreadable one sorts lowest. @param {string} a @param {string} b */
export function compareVersions(a, b) {
  const parts = (v) => {
    const m = String(v ?? "").match(/^\s*v?(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [-1, -1, -1];
  };
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/**
 * The fixed command (argv, program first) that prints a machine's `$HOME` and
 * `$XDG_STATE_HOME` on two lines. `exec` with `{ on }` runs argv without a shell,
 * so the `sh -c` is part of it.
 * @returns {string[]}
 */
export const machineEnvArgs = () => ["sh", "-c", 'printf "%s\\n%s" "$HOME" "$XDG_STATE_HOME"'];

/**
 * A machine's home and `<state>` folder (`$XDG_STATE_HOME`, else `<home>/.local/state`)
 * from `machineEnvArgs()` output; null when no absolute home came back.
 * @param {string} stdout
 * @returns {MachineEnv | null}
 */
export function parseMachineEnv(stdout) {
  const [h = "", s = ""] = String(stdout ?? "").split("\n");
  const home = h.trim().replace(/\/+$/, "");
  if (!home.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(home)) return null;
  const xdg = s.trim();
  return { home, stateDir: xdg.startsWith("/") ? xdg.replace(/\/+$/, "") : `${home}/.local/state` };
}

const isHere = (on) => on === undefined || on === null || on === "";

/** Runs `exec`, turning a throw into null. */
async function tryExec(exec, cmd, args, on) {
  try {
    return await exec(cmd, args, isHere(on) ? { timeout: 10000 } : { on, timeout: 10000 });
  } catch {
    return null;
  }
}

/**
 * A machine's home: this computer's `home` string, or `home(on)`, else asked of that
 * machine through `exec`. A `home` string is never used for another machine.
 * @param {{ exec: Exec, home?: HomeSource, on?: string }} deps
 * @returns {Promise<MachineEnv | null>}
 */
export async function machineEnv({ exec, home, on }) {
  let h;
  if (typeof home === "function") h = home(/** @type {string} */ (on));
  else if (isHere(on)) h = home;
  if (h) return { home: h, stateDir: `${h.replace(/\/+$/, "")}/.local/state` };
  const [cmd, ...args] = machineEnvArgs();
  const r = await tryExec(exec, cmd, args, on);
  return r && (r.code === undefined || r.code === 0) ? parseMachineEnv(r.stdout ?? "") : null;
}

/**
 * Finds `tool` on a machine: `<tool> --version` from the PATH, then
 * `<that machine's home>/.cargo/bin/<tool>`.
 * @param {{ exec: Exec, home?: HomeSource, on?: string, env?: MachineEnv | null }} deps `env` is the machine's already-learned home (null: unknown)
 * @param {string} tool
 * @returns {Promise<ToolResult>}
 */
export async function detect({ exec, home, on, env }, tool) {
  const spec = TOOLS[tool];
  const minimum = spec ? spec.min : "0.0.0";
  /** @type {(state: ToolState, path: string | null, version: string | null) => ToolResult} */
  const result = (state, path, version) => ({ tool, state, path, version, minimum, hint: hintFor(tool, state, version) });
  /** @type {string[]} */
  const candidates = [tool];
  const e = env === undefined ? await machineEnv({ exec, home, on }) : env;
  if (e && e.home) candidates.push(`${e.home}/.cargo/bin/${tool}`);

  /** @type {ToolResult | null} */
  let found = null;
  for (const path of candidates) {
    const r = await tryExec(exec, path, ["--version"], on);
    if (!r || r.code === 127) continue;
    const version = r.code && r.code !== 0 ? null : parseVersion(r.stdout ?? "", tool);
    if (!version) {
      found = found || result("broken", path, null);
    } else if (compareVersions(version, minimum) < 0) {
      found = found || result("too-old", path, version);
    } else {
      return result("available", path, version);
    }
  }
  return found || result("missing", null, null);
}

export const REPROBE_MS = 5 * 60 * 1000;

/**
 * Detection with a cache per machine and tool. A result that is not `available` is
 * probed again after 5 minutes; `invalidate` forces it (for a call that failed to start).
 * A machine's home is learned once and kept; `machine(on)` gives it (and its `<state>` folder).
 * @param {{ exec: Exec, home?: HomeSource, now?: () => number }} deps
 */
export function makeTools({ exec, home, now = () => Date.now() }) {
  /** @type {Map<string, { at: number, result: Promise<ToolResult>, settled: ToolResult | null }>} */
  const cache = new Map();
  /** @type {Map<string, MachineEnv>} */
  const envs = new Map();
  const machineKey = (on) => (isHere(on) ? "" : String(on));
  const key = (tool, on) => `${machineKey(on)}\u0000${tool}`;

  /** @param {string} [on] @returns {Promise<MachineEnv | null>} */
  async function machine(on) {
    const k = machineKey(on);
    const known = envs.get(k);
    if (known) return known;
    const e = await machineEnv({ exec, home, on });
    if (e) envs.set(k, e);
    return e;
  }

  return {
    machine,
    /** @param {string} tool @param {string} [on] @returns {Promise<ToolResult>} */
    async get(tool, on) {
      const k = key(tool, on);
      const hit = cache.get(k);
      if (hit && !(hit.settled && hit.settled.state !== "available" && now() - hit.at >= REPROBE_MS)) return hit.result;
      /** @type {{ at: number, settled: ToolResult | null, result: Promise<ToolResult> }} */
      const entry = {
        at: now(),
        settled: null,
        result: machine(on)
          .then((env) => detect({ exec, home, on, env }, tool))
          .then((r) => {
            entry.settled = r;
            entry.at = now();
            return r;
          }),
      };
      cache.set(k, entry);
      try {
        return await entry.result;
      } catch (err) {
        if (cache.get(k) === entry) cache.delete(k);
        throw err;
      }
    },
    /** @param {string} tool @param {string} [on] */
    invalidate(tool, on) {
      cache.delete(key(tool, on));
    },
  };
}
