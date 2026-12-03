import type { ModuleManifest } from '@/core/modules/types';

export const manifest: ModuleManifest = {
  id: 'enquiry',
  name: { hi: 'प्रवेश पूछताछ', en: 'Admission Enquiry' },
  version: '1.0.0',
  depends: [],
  tables: ['enq_leads'],
  nav: [
    {
      id: 'enquiry',
      href: '/enquiry',
      label: { hi: 'पूछताछ', en: 'Enquiries' },
      permission: 'enquiry:read',
    },
  ],
  permissions: ['enquiry:read', 'enquiry:write', 'enquiry:export'],
};
