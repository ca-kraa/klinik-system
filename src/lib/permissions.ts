import type { StaffRole } from '../stores/seed';


export const COMPLETE_VISIT_ROLES: StaffRole[] = ['apoteker', 'superadmin'];

export const canCompleteVisit = (role: StaffRole | undefined): boolean =>
  role !== undefined && COMPLETE_VISIT_ROLES.includes(role);
