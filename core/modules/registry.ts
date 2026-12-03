import type { ModuleManifest, NavItem, TenantModuleRow } from '@/core/modules/types';
import { manifest as enquiry } from '@/modules/enquiry/manifest';

/** The module registry. Add a module here + its manifest; nothing else changes. */
export const ALL_MODULES: ModuleManifest[] = [enquiry];

export function getModule(id: string): ModuleManifest | undefined {
  return ALL_MODULES.find((m) => m.id === id);
}

export function isModuleId(id: string): boolean {
  return ALL_MODULES.some((m) => m.id === id);
}

export function permissionsForRole(role: string, manifest: ModuleManifest): string[] {
  if (role === 'admin') return manifest.permissions;
  // staff: read-only for now
  return manifest.permissions.filter((p) => p.endsWith(':read'));
}

/** Sidebar is generated from enabled modules' manifests. No hardcoded menu. */
export function buildNav(rows: TenantModuleRow[], role: string): NavItem[] {
  const enabled = new Set(rows.filter((r) => r.enabled).map((r) => r.module_id));
  const out: NavItem[] = [];
  for (const m of ALL_MODULES) {
    if (!enabled.has(m.id)) continue;
    const perms = permissionsForRole(role, m);
    for (const item of m.nav) {
      if (perms.includes(item.permission)) out.push(item);
    }
  }
  return out;
}

/** Enabled module ids, honouring depends[]. */
export function resolveEnabled(rows: TenantModuleRow[]): string[] {
  const enabled = new Set(rows.filter((r) => r.enabled).map((r) => r.module_id));
  for (const id of [...enabled]) {
    const m = getModule(id);
    if (!m) {
      enabled.delete(id);
      continue;
    }
    if (!m.depends.every((d) => enabled.has(d))) enabled.delete(id);
  }
  return [...enabled];
}
