export const SIP_TRANSPORTS = ['UDP', 'TCP', 'TLS'] as const;
export type SipTransport = (typeof SIP_TRANSPORTS)[number];

export type TelephonyConnectionStatus = 'pending' | 'connected' | 'error' | 'disabled';
export type TelephonyCallStatus = 'pending' | 'initiated' | 'failed';

export interface TelephonySettings {
  id: number;
  version: number;
  sipServer: string;
  sipPort: number;
  sipTransport: SipTransport;
  sipExtension: string;
  sipDisplayName: string;
  sipSecretConfigured: boolean;
  amiHost: string;
  amiPort: number;
  amiUseTls: boolean;
  amiUsername: string;
  amiSecretConfigured: boolean;
  dialContext: string;
  callerId: string;
  callTimeoutSeconds: number;
  enabled: boolean;
  status: TelephonyConnectionStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  lastCallAt: string | null;
  updatedAt: string;
}

export interface TelephonyCall {
  id: number;
  actionId: string;
  ticketId: number;
  customerName: string;
  destination: string;
  operatorExtension: string;
  status: TelephonyCallStatus;
  providerResponse: string | null;
  error: string | null;
  createdAt: string;
  initiatedAt: string | null;
}

export interface TelephonyOverview {
  encryptionConfigured: boolean;
  settings: TelephonySettings | null;
  recentCalls: TelephonyCall[];
}

export interface SaveTelephonySettingsInput {
  expectedVersion?: number;
  sipServer: string;
  sipPort: number;
  sipTransport: SipTransport;
  sipExtension: string;
  sipDisplayName: string;
  sipSecret?: string;
  amiHost: string;
  amiPort: number;
  amiUseTls: boolean;
  amiUsername: string;
  amiSecret?: string;
  dialContext: string;
  callerId?: string;
  callTimeoutSeconds: number;
}

export interface OriginateCallResult {
  call: TelephonyCall;
  timelineRecorded: boolean;
}
