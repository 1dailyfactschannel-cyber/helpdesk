export type {
  Channel,
  CreateMessageInput,
  CreateTicketInput,
  Message,
  MessageKind,
  Priority,
  Ticket,
  TicketActivityEvent,
  TicketEventType,
  TicketPatch,
  TicketStatus,
  WorkMode,
} from '@contracts/helpdesk';
export { TICKET_EVENT_TYPE_LABELS } from '@contracts/helpdesk';
export { CHANNELS } from '@contracts/helpdesk';

export type {
  ChannelAccount,
  ChannelDelivery,
  ChannelDeliveryStatus,
  ChannelEvent,
  ChannelEventStatus,
  ChannelOverview,
  ChannelProvider,
  ChannelRegistrationStatus,
} from '@contracts/channels';

export type {
  ApiScope,
  ApiToken,
  CreatedApiToken,
  CreatedWebhookSubscription,
  EmailTemplate,
  SmtpStatus,
  WebhookDelivery,
  WebhookDeliveryAttempt,
  WebhookDeliveryDetails,
  WebhookDeliveryStatus,
  WebhookEventType,
  WebhookStatus,
  WebhookSubscription,
} from '@contracts/integrations';

export type {
  ClientAutomationRule,
  ClientGroup,
  ClientGroupAssignmentSource,
  ClientListItem,
  ClientsOverview,
  CreateClientAutomationInput,
  CreateClientGroupInput,
} from '@contracts/clients';

export type {
  OriginateCallResult,
  SaveTelephonySettingsInput,
  SipTransport,
  TelephonyCall,
  TelephonyConnectionStatus,
  TelephonyOverview,
  TelephonySettings,
} from '@contracts/telephony';

export type {
  CreateAgentInput,
  CreateCustomFieldInput,
  CreateDepartmentInput,
  CreateLabelInput,
  CreateTeamInput,
  CustomFieldDefinition,
  CustomFieldScope,
  CustomFieldType,
  CustomFieldValue,
  OrgAgent,
  OrgDepartment,
  OrgTeam,
  TicketConfigurationOverview,
  TicketCustomFieldValue,
  TicketLabel,
  TicketOrganization,
  UpdateCustomFieldInput,
} from '@contracts/ticketConfiguration';
export { CUSTOM_FIELD_TYPES } from '@contracts/ticketConfiguration';

export type { TicketAttachment, UploadedAttachment } from '@contracts/attachments';
export { ATTACHMENT_MAX_BYTES } from '@contracts/attachments';

export type { TicketFolder, TicketFolderCriteria } from '@contracts/folders';
export { EMPTY_FOLDER_CRITERIA, FOLDER_LIMITS } from '@contracts/folders';

export type View = 'tickets' | 'clients' | 'bots' | 'channels' | 'analytics';

export interface ToastData {
  id: number;
  title: string;
  description?: string;
  tone?: 'success' | 'error';
}

export interface NotificationItem {
  id: string;
  title: string;
  text: string;
  time: string;
  ticketId: number;
  read: boolean;
}

export interface NotificationPreferences {
  toast: boolean;
  sound: boolean;
  browser: boolean;
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';
export type NotificationSoundStatus = 'unsupported' | 'locked' | 'ready' | 'blocked';

export type {
  ReportDimensionKey,
  ReportFilter,
  ReportFilterOptions,
  ReportMetricFormat,
  ReportMetricKey,
  ReportMetricValue,
  ReportPeriod,
  ReportResult,
  ReportRow,
  ReportSpec,
} from '@contracts/reports';
export { REPORT_DIMENSIONS, REPORT_FILTER_DIMENSIONS, REPORT_METRICS } from '@contracts/reports';
export type {
  FormField,
  FormFieldType,
  FormSubmissionResult,
  FormSubmissionValues,
  PublicForm,
  TicketForm,
} from '@contracts/forms';
export { FORM_FIELD_LIMITS, FORM_FIELD_TYPE_LABELS, FORM_FIELD_TYPES } from '@contracts/forms';
export { PRIORITIES, TICKET_STATUSES } from '@contracts/helpdesk';
