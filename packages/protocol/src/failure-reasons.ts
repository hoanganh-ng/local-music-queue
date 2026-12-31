export const FAILURE_REASONS = [
  "This song cannot be played outside YouTube",
  "This song is not available",
  "The song took too long to start",
  "The player had a problem",
] as const;

export type FailureReason = (typeof FAILURE_REASONS)[number];
