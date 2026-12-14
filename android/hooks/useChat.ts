import { useState, useCallback } from "react";
import type { Message, ChatState, SendMessageRequest } from "@/types/chat";
import { chatService } from "@/services/api";
import { getSendMessageErrorMessage } from "@/services/api/chatErrors";
import { createMessageAttachmentBadges } from "@/components/chat/messageAttachmentBadges";

export function useChat() {
  const [state, setState] = useState<ChatState>({
    messages: [],
    isLoading: false,
    error: null,
  });

  const sendMessage = useCallback(
    async (
      content: string,
      options: Pick<SendMessageRequest, "attachments" | "conversationId"> = {},
    ) => {
      if (!content.trim()) return;

      const attachmentBadges = createMessageAttachmentBadges(
        options.attachments,
      );
      const userMessage: Message = {
        id: `user_${Date.now()}`,
        content: content.trim(),
        role: "user",
        timestamp: new Date(),
        status: "sending",
        ...(attachmentBadges.length ? { attachments: attachmentBadges } : {}),
      };

      setState((prev) => ({
        ...prev,
        messages: [...prev.messages, userMessage],
        isLoading: true,
        error: null,
      }));

      try {
        const response = await chatService.sendMessage({
          content: userMessage.content,
          ...(options.conversationId
            ? { conversationId: options.conversationId }
            : {}),
          ...(options.attachments?.length
            ? { attachments: options.attachments }
            : {}),
        }, state.messages.map(({ role, content }) => ({ role, content })));
        const assistantMessage = response.message;

        setState((prev) => ({
          ...prev,
          messages: prev.messages
            .map((msg) =>
              msg.id === userMessage.id
                ? { ...msg, status: "sent" as const }
                : msg,
            )
            .concat(assistantMessage),
          isLoading: false,
        }));
      } catch (error) {
        const errorMessage = getSendMessageErrorMessage(error);
        setState((prev) => ({
          ...prev,
          messages: prev.messages.map((msg) =>
            msg.id === userMessage.id
              ? { ...msg, status: "error" as const, errorMessage }
              : msg,
          ),
          isLoading: false,
          error: errorMessage,
        }));
      }
    },
    [state.messages],
  );

  const addLocalMessage = useCallback(
    (content: string, role: "user" | "assistant" = "assistant") => {
      const message: Message = {
        id: `local_${Date.now()}`,
        content,
        role,
        timestamp: new Date(),
        status: "sent",
      };
      setState((prev) => ({
        ...prev,
        messages: [...prev.messages, message],
      }));
    },
    [],
  );

  const updateVoiceCaption = useCallback((caption: { id: string; content: string; role: "user" | "assistant" }) => {
    setState(previous => {
      const existing = previous.messages.find(message => message.id === caption.id);
      return { ...previous, messages: existing
        ? previous.messages.map(message => message.id === caption.id ? { ...message, content: caption.content } : message)
        : [...previous.messages, { ...caption, timestamp: new Date(), status: "sent" as const }] };
    });
  }, []);

  const clearMessages = useCallback(() => {
    setState({ messages: [], isLoading: false, error: null });
  }, []);

  return {
    ...state,
    sendMessage,
    addLocalMessage,
    updateVoiceCaption,
    clearMessages,
  };
}
