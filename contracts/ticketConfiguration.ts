export const CUSTOM_FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'single_select',
  'multi_select',
  'boolean',
] as const;

export const CUSTOM_FIELD_SCOPES = ['global', 'department'] as const;

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];
export type CustomFieldScope = (typeof CUSTOM_FIELD_SCOPES)[number];
export type CustomFieldValue = string | number | boolean | string[] | null;

export interface OrgAgent {
  id: number;
  teamId: number;
  name: string;
  email: string | null;
  enabled: boolean;
}

export interface OrgTeam {
  id: number;
  departmentId: number;
  name: string;
  description: string;
  enabled: boolean;
  agents: OrgAgent[];
}

export interface OrgDepartment {
  id: number;
  name: string;
  description: string;
  enabled: boolean;
  teams: OrgTeam[];
}

export interface TicketLabel {
  id: number;
  name: string;
  color: string;
  enabled: boolean;
}

export interface CustomFieldDefinition {
  id: number;
  key: string;
  name: string;
  description: string;
  type: CustomFieldType;
  scope: CustomFieldScope;
  departmentId: number | null;
  departmentName: string | null;
  required: boolean;
  enabled: boolean;
  options: string[];
  position: number;
  version: number;
}

export interface TicketConfigurationOverview {
  departments: OrgDepartment[];
  labels: TicketLabel[];
  fields: CustomFieldDefinition[];
}

export interface TicketOrganization {
  departmentId: number | null;
  teamId: number | null;
  agentId: number | null;
  departmentName: string | null;
  teamName: string | null;
  agentName: string | null;
}

export interface TicketCustomFieldValue {
  fieldId: number;
  value: CustomFieldValue;
}

export interface CreateDepartmentInput {
  name: string;
  description?: string;
}

export interface CreateTeamInput {
  departmentId: number;
  name: string;
  description?: string;
}

export interface CreateAgentInput {
  teamId: number;
  name: string;
  email?: string;
}

export interface CreateLabelInput {
  name: string;
  color: string;
}

export interface CustomFieldDefinitionInput {
  name: string;
  description?: string;
  type: CustomFieldType;
  scope: CustomFieldScope;
  departmentId?: number | null;
  required: boolean;
  options?: string[];
}

export interface CreateCustomFieldInput extends CustomFieldDefinitionInput {
  key: string;
}

export interface UpdateCustomFieldInput extends CustomFieldDefinitionInput {
  id: number;
  expectedVersion: number;
  position: number;
}
