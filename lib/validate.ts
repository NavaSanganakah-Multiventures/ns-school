export interface FieldError {
  field: string;
  code: string;
}

export interface LeadInput {
  student_name: string;
  parent_name: string;
  phone: string;
  class: string;
  message: string | null;
}

const MAX_NAME = 80;
const MAX_MESSAGE = 500;

/** Returns normalised +91XXXXXXXXXX, or null. */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  let ten = digits;
  if (digits.length === 12 && digits.startsWith('91')) ten = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) ten = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return `+91${ten}`;
}

function clean(v: unknown): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
}

export function validateLead(
  body: unknown,
  opts: { classes: string[]; enabledFields: string[] },
): { ok: true; value: LeadInput } | { ok: false; errors: FieldError[] } {
  const b = (body ?? {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const enabled = new Set(opts.enabledFields);
  const isOn = (f: string) => enabled.size === 0 || enabled.has(f);

  const student_name = clean(b.student_name);
  if (student_name.length < 2 || student_name.length > MAX_NAME) {
    errors.push({ field: 'student_name', code: 'invalid_name' });
  }

  let parent_name = clean(b.parent_name);
  if (isOn('parent_name') && parent_name.length < 2) {
    errors.push({ field: 'parent_name', code: 'invalid_name' });
  }
  if (parent_name.length > MAX_NAME) errors.push({ field: 'parent_name', code: 'invalid_name' });

  const phone = normalizePhone(b.phone);
  if (!phone) errors.push({ field: 'phone', code: 'invalid_phone' });

  const className = clean(b.class);
  if (!className || !opts.classes.includes(className)) {
    errors.push({ field: 'class', code: 'invalid_class' });
  }

  const rawMessage = clean(b.message);
  if (rawMessage.length > MAX_MESSAGE) errors.push({ field: 'message', code: 'too_long' });

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      student_name,
      parent_name,
      phone: phone as string,
      class: className,
      message: rawMessage ? rawMessage : null,
    },
  };
}
