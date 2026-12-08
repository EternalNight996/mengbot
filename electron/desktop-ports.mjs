/** The desktop app serves its own page on the first of these that is free; each has its own page storage. */
export const DESKTOP_PORTS = Object.freeze([8799, 18799, 28799]);

const MAX_PORT = 65535;

/**
 * The ports this build tries for its own server, the one it wants first.
 *
 * `current` is the port the build already picked for itself (a Store package prefers 8798, the website installer 8799), so it
 * stays at the head and the shared list follows without it. The fixed port is a preference, not a reservation: an MSIX package
 * and the website installer carry different package identities, so neither single-instance lock excludes the other and both
 * can run side by side -- a build whose own port is taken has to fall back down the list instead of failing to start.
 *
 * @param {number} current the port this build prefers
 * @param {readonly number[]} [all] every port any build may end up on, in historical order
 * @returns {number[]} each usable port once, `current` first
 */
export function serverPortCandidates(current, all = DESKTOP_PORTS) {
  const candidates = [];
  for (const port of [current, ...all]) {
    if (!Number.isInteger(port) || port < 1 || port > MAX_PORT) continue;
    if (candidates.includes(port)) continue;
    candidates.push(port);
  }
  return candidates;
}
