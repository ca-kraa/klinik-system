import type { StaffRole } from '../stores/seed';

/** Peran yang boleh menandai kunjungan selesai: apoteker & Super Admin saja. */
export const COMPLETE_VISIT_ROLES: StaffRole[] = ['apoteker', 'superadmin'];

export const canCompleteVisit = (role: StaffRole | undefined): boolean =>
  role !== undefined && COMPLETE_VISIT_ROLES.includes(role);
