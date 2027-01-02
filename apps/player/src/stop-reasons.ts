export const STOP_CODES = {
  outdated: 20,
  replaced: 21,
  "no-browser": 22,
  "no-screen": 23,
} as const;
export type StopReason = keyof typeof STOP_CODES;
export class CannotRun extends Error {
  readonly reason: StopReason;
  constructor(message: string, reason: StopReason) {
    super(message);
    this.reason = reason;
  }
}
