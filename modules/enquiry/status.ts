/** Shared by the API (validation) and the UI (allowed dropdown options). */
export const STATUSES = ['NEW', 'CONTACTED', 'VISITED', 'ADMITTED', 'LOST'] as const;
export type LeadStatus = (typeof STATUSES)[number];

export const STATUS_FLOW: Record<LeadStatus, LeadStatus[]> = {
  NEW: ['CONTACTED', 'LOST'],
  CONTACTED: ['VISITED', 'LOST'],
  VISITED: ['ADMITTED', 'LOST'],
  ADMITTED: [],
  LOST: [],
};

export function isLeadStatus(v: unknown): v is LeadStatus {
  return typeof v === 'string' && (STATUSES as readonly string[]).includes(v);
}

export function canTransition(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return true;
  return STATUS_FLOW[from]?.includes(to) ?? false;
}
