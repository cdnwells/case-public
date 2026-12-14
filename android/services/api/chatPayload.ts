import { createNetworkSafeJsonBody } from "../../constants/audioBuffer";
import type { ChatImageAttachmentRequest } from "../../types/chat";

interface BrokerChatPayload {
  content: string;
  history?: { role: "user" | "assistant"; content: string }[];
  attachments?: Pick<ChatImageAttachmentRequest, "type" | "mimeType" | "dataBase64">[];
}

export function createChatMessagePayload(request: BrokerChatPayload): string {
  return createNetworkSafeJsonBody(request);
}
