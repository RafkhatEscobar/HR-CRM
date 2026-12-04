export type StaffStatus = {
  id: string;
  name: string;
  color: string;
  active: boolean;
  version: number;
};

export type StaffSelection = {
  statusId: string;
  updatedAt: string;
};

export type StaffStatusPerson = {
  id: string;
  name: string;
  statusId: string | null;
  updatedAt: string | null;
};

export type StaffStatusData = {
  statuses: StaffStatus[];
  mine: StaffSelection | null;
  staff: StaffStatusPerson[];
  canManage: boolean;
  canSelect: boolean;
  canViewStaff: boolean;
};
