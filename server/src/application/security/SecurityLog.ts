// Records of copy-protection events. Kept for a limited time (see the privacy policy), so not
// in the database journals that are never pruned.
export type SecurityEvent = {
  readonly event: 'challenge' | 'flagged' | 'trap' | 'undeliverable' | 'verified';
  readonly userId: string;
  readonly ip: string;
  readonly userAgent: string;
  readonly score?: number;
  readonly reasons?: readonly string[];
};

export interface SecurityLog {
  record(event: SecurityEvent): void;
}
