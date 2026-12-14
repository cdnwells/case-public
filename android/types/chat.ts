export interface Message {
  id: string;
  content: string;
  role: 'user' | 'assistant';
  timestamp: Date;
  status: 'sending' | 'sent' | 'error';
  attachments?: MessageAttachment[];
  errorMessage?: string;
}

export interface ChatState {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
}

export type ChatImageAttachmentMimeType = 'image/jpeg' | 'image/png';
export type ChatImageAttachmentContentType = ChatImageAttachmentMimeType;

export interface ChatImageAttachmentRequest {
  type: 'image';
  mimeType: ChatImageAttachmentMimeType;
  contentType: ChatImageAttachmentContentType;
  dataBase64: string;
  file: string;
  encoding: 'base64';
  imageSource: string;
  name: string;
  sizeBytes: number;
  source: 'file-picker';
}

export type ChatAttachmentRequest = ChatImageAttachmentRequest;

export interface MessageAttachment {
  id: string;
  type: ChatAttachmentRequest['type'];
  name: string;
  mimeType?: string;
}

export interface SendMessageRequest {
  content: string;
  conversationId?: string;
  attachments?: ChatAttachmentRequest[];
}

export interface SendMessageResponse {
  message: Message;
}
