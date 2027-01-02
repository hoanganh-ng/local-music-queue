export const UNPAIRED_PLAYERS_WAITING = 50;

/** A player may ask for its next pairing code this long before the last one ends. */
export const NEW_CODE_EARLY_MS = 60_000;
/** Far more than 40 characters of any kind need, so only a request nobody typed is that long. */
export const NAME_REQUEST_MAX = 1_000;
