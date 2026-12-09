// Pure: the size steps behind the sizes keys, over { zoom, font_size } (the shape of settings.json). Zoom scales the whole app, terminals
// included (a terminal shows at font_size × zoom), so app steps rescale font_size to keep the
// terminal where it was, and terminal steps change font_size alone.

export const DEFAULT_FONT_SIZE = 14;
export const ZOOM_STEP = 0.1;
const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Terminal text one point bigger (d = 1) or smaller (d = -1), 8 to 32. */
export function terminalStep(person, d) {
  const size = person.font_size ?? DEFAULT_FONT_SIZE;
  return { ...person, font_size: clamp(Math.round(size) + d, 8, 32) };
}

/** Everything but the terminal text one zoom step bigger or smaller, 0.5 to 3. */
export function appStep(person, d) {
  const zoom = person.zoom ?? 1;
  const next = round(clamp(zoom + d * ZOOM_STEP, 0.5, 3), 2);
  if (next === round(zoom, 2)) return person;
  const shown = (person.font_size ?? DEFAULT_FONT_SIZE) * zoom;
  return { ...person, zoom: next, font_size: round(shown / next, 2) };
}

/** What the person sees: app size as a percent, terminal text in px on screen. */
export function describe(person) {
  const zoom = person.zoom ?? 1;
  return { app: Math.round(zoom * 100), terminal: round((person.font_size ?? DEFAULT_FONT_SIZE) * zoom, 1) };
}
