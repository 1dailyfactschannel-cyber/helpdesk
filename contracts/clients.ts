export type ClientGroupAssignmentSource = 'manual' | 'automation';

export interface ClientGroup {
  id: number;
  name: string;
  description: string;
  memberCount: number;
  ruleCount: number;
}

export interface ClientAutomationRule {
  id: number;
  name: string;
  domainMask: string;
  groupId: number;
  groupName: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClientListItem {
  id: number;
  name: string;
  initials: string;
  email: string | null;
  phone: string | null;
  messengerHandle: string | null;
  group: { id: number; name: string } | null;
  assignmentSource: ClientGroupAssignmentSource | null;
  assignmentRuleId: number | null;
  activeTickets: number;
  totalTickets: number;
  lastActivityAt: string | null;
  createdAt: string;
}

export interface ClientsOverview {
  clients: ClientListItem[];
  groups: ClientGroup[];
  automations: ClientAutomationRule[];
}

export interface CreateClientGroupInput {
  name: string;
  description?: string;
}

export interface CreateClientAutomationInput {
  name: string;
  domainMask: string;
  groupId: number;
}
