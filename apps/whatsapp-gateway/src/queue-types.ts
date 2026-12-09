export type DeliveryReceipt = 'server' | 'rejected' | 'delivered' | 'read';
export type QueueAttempt = { id: string; session: string; started: number; result: 'running' | 'submitted' | 'unknown' | 'not_started'; finished?: number; late?: 'submitted' | 'unknown'; lateAt?: number; messageId?: string; receipt?: DeliveryReceipt; receiptAt?: number };
export type ReplyPurpose = 'verify-stop' | 'stop-hint' | 'stop-guidance' | 'already-active' | 'already-stopped' | 'activated';
export type QueueJob = {
  id: string; branch: string; phone: string; text: string; kind: 'otp' | 'text' | 'service'; created: number; expires: number;
  status: 'queued' | 'sending' | 'waiting_retry' | 'waiting_event' | 'waiting_directory' | 'blocked' | 'submitted' | 'unknown' | 'expired' | 'cancelled';
  direct?: boolean;
  replyPurpose?: ReplyPurpose;
  nextAt: number; activeSession: string | null; activeCount: number; visited: string[];
  eventSignature: string; eventSeen: boolean; attempts: QueueAttempt[];
};
/** GW-09: status berhenti per ranting -> nomor penerima ternormalisasi. */
export type RecipientStopRecord = { stopped: boolean; pending: boolean; lastCommand?: string };
export type RecipientStopState = Record<string, Record<string, RecipientStopRecord>>;
