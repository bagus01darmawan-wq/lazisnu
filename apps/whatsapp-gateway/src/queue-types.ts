export type DeliveryReceipt = 'server' | 'rejected' | 'delivered' | 'read';
export type QueueAttempt = { id: string; session: string; started: number; result: 'running' | 'submitted' | 'unknown' | 'not_started'; finished?: number; late?: 'submitted' | 'unknown'; lateAt?: number; messageId?: string; receipt?: DeliveryReceipt; receiptAt?: number };
export type ReplyPurpose = 'verify-stop' | 'stop-hint' | 'stop-guidance' | 'already-active' | 'already-stopped' | 'activated';
export type QueueJob = {
  id: string; branch: string; phone: string; text: string; kind: 'otp' | 'text' | 'service'; created: number; expires: number;
  status: 'queued' | 'sending' | 'waiting_retry' | 'waiting_event' | 'waiting_directory' | 'blocked' | 'submitted' | 'unknown' | 'expired' | 'cancelled';
  direct?: boolean;
  /** Isi dan nomor sudah dibersihkan; metadata tertahan sampai dapat diarsipkan. */
  redacted?: boolean;
  replyPurpose?: ReplyPurpose;
  nextAt: number; activeSession: string | null; activeCount: number; visited: string[];
  eventSignature: string; eventSeen: boolean; attempts: QueueAttempt[];
};
/** GW-09: status berhenti per ranting -> nomor penerima ternormalisasi. */
export type RecipientStopRecord = { stopped: boolean; pending: boolean; lastCommand?: string };
export type RecipientStopState = Record<string, Record<string, RecipientStopRecord>>;
export type TerminalQueueStatus = 'submitted' | 'unknown' | 'expired' | 'cancelled';
/** GW-11: metadata minimal tanpa teks/nomor setelah retensi 60 hari sambil menunggu konfirmasi backend. */
export type ArchivedJobHistory = {
  id: string;
  branch: string;
  kind: 'text';
  status: TerminalQueueStatus;
  created: number;
  expires: number;
  attempts: QueueAttempt[];
  archivedAt: number;
  version: number;
  acknowledgedVersion?: number;
  retainUntil?: number;
};
export type GatewayHistoryAttempt = {
  id: string;
  started: number;
  result: QueueAttempt['result'];
  finished?: number;
  late?: 'submitted' | 'unknown';
  late_at?: number;
  receipt?: DeliveryReceipt;
  receipt_at?: number;
};
export type GatewayHistoryHandoffItem = {
  id: string;
  branch_id: string;
  status: TerminalQueueStatus;
  receipt: DeliveryReceipt | null;
  unknown: boolean;
  attempts: GatewayHistoryAttempt[];
  version: number;
};
export type GatewayHistoryAckItem = {
  id: string;
  branch_id: string;
  version: number;
  outcome: 'saved' | 'not_found';
  retain_until: number | null;
};
