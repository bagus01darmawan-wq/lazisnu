import { Errors } from '../utils/errorCatalog';
import { normalizePhoneTo62 } from '../utils/phone';

/** Resolve the legacy input alias without silently choosing between conflicting values. */
export function resolveOwnerNumber(input: {
  owner_whatsapp?: string | null;
  owner_phone?: string | null;
}): string | undefined {
  const whatsapp = input.owner_whatsapp || undefined;
  const phone = input.owner_phone || undefined;
  if (whatsapp && phone && whatsapp !== phone) {
    // Only compare common Indonesian formatting; arbitrary characters must not
    // become an apparently equivalent number merely by stripping them.
    const comparable = (value: string) => /^[+\d\s().-]+$/.test(value) && /\d/.test(value);
    if (!comparable(whatsapp) || !comparable(phone) ||
        normalizePhoneTo62(whatsapp) !== normalizePhoneTo62(phone)) {
      throw Errors.VALIDATION_ERROR('owner_whatsapp dan owner_phone berbeda');
    }
  }
  return whatsapp ?? phone;
}
