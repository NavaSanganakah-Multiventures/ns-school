export interface LocalizedText {
  hi: string;
  en: string;
}

export interface NavItem {
  id: string;
  href: string;
  label: LocalizedText;
  permission: string;
}

/**
 * manifest.ts = { id, name, version, depends[], tables[], nav[], permissions[] }
 */
export interface ModuleManifest {
  id: string;
  name: LocalizedText;
  version: string;
  depends: string[];
  tables: string[];
  nav: NavItem[];
  permissions: string[];
}

export interface TenantModuleRow {
  module_id: string;
  enabled: boolean;
  config: Record<string, unknown>;
}
