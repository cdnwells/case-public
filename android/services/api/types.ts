import Constants from "expo-constants";

export type OpenAITtsVoice = "marin" | "cedar";

export interface SynthesizeSpeechRequest {
  input: string;
  voice?: OpenAITtsVoice;
  instructions?: string;
}

export interface SynthesizeSpeechResponse {
  uri: string;
  voice: OpenAITtsVoice;
  contentType: string;
}

export type OpenAILiveActivationSource =
  | "approved_voice"
  | "wake_word"
  | "manual";

export interface LiveHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CreateLiveSessionRequest {
  history?: LiveHistoryMessage[];
  signal?: AbortSignal;
  sdp: string;
  conversationId?: string;
  activationSource?: OpenAILiveActivationSource;
  safetyIdentifier?: string;
}

export interface CreateLiveSessionResponse {
  sessionId: string;
  controlToken?: string;
  sdp: string;
  model: string;
  voice: OpenAITtsVoice;
}

const extra = Constants.expoConfig?.extra;

// The broker is the only app backend. Never fall back to the removed Hub.
export const OPENAI_REALTIME_BASE_URL = (
  process.env.EXPO_PUBLIC_CASE_REALTIME_URL || extra?.caseRealtimeUrl || ""
).trim().replace(/\/+$/, "");
