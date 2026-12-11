export type ChatGptSessionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reauth_required";

export interface ChatGptIdentity {
  name?: string | null;
  email?: string | null;
}

export interface ChatGptProfileSummary {
  id: string;
  label: string;
  clientId: string;
  subject: string;
  identity: ChatGptIdentity;
  status: ChatGptSessionStatus;
  sharing: boolean;
  scopes: string[];
  savedAt: number;
  isActive: boolean;
}

export interface ChatGptSessionState {
  status: ChatGptSessionStatus;
  activeProfileId: string | null;
  sharing: boolean;
  identity: ChatGptIdentity | null;
  clientId: string | null;
  subject: string | null;
  scopes: string[];
  lastError?: string | null;
}

export interface ChatGptModelOption {
  slug: string;
  displayName: string;
  visibility: string;
}

export const INITIAL_CHATGPT_SESSION: ChatGptSessionState = {
  status: "disconnected",
  activeProfileId: null,
  sharing: false,
  identity: null,
  clientId: null,
  subject: null,
  scopes: [],
  lastError: null,
};
