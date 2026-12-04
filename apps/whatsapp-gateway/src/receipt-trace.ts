import { createHmac, randomBytes } from 'node:crypto';

// Process-local key keeps diagnostic correlation useful within one run without
// putting WhatsApp message IDs into logs or making tokens stable across runs.
const traceKey = randomBytes(32);

export function receiptTraceId(messageId: string | undefined): string | undefined {
  if (!messageId) return undefined;
  return createHmac('sha256', traceKey).update(messageId).digest('hex').slice(0, 16);
}

export function writeReceiptDiagnostic(fields: string): void {
  process.stdout.write(`Tanda terima diagnostik: waktu=${new Date().toISOString()} ${fields}.\n`);
}
