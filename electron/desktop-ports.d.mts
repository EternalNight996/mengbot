/** The desktop app serves its own page on the first of these that is free; each has its own page storage. */
export declare const DESKTOP_PORTS: readonly number[];

/** The ports this build tries for its own server, the one it prefers first, each port once. */
export declare function serverPortCandidates(current: number, all?: readonly number[]): number[];
