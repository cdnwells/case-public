import type {
  CreateLiveSessionRequest,
  CreateLiveSessionResponse,
  SynthesizeSpeechRequest,
  SynthesizeSpeechResponse,
} from "../api/types";
import { Directory, File, Paths } from "expo-file-system";
import { createChatMessagePayload } from "../api/chatPayload";
import { boundedLiveHistory } from "./liveConversation";
import type { Message, SendMessageRequest, SendMessageResponse } from "../../types/chat";
import {
  OPENAI_REALTIME_BASE_URL,
} from "../api/types";

type LiveSessionApiResponse = {
  model?: string;
  session?: { id?: string; model?: string };
  transport?: { sdp?: string };
  voice?: string;
};

export function isBrokerOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value && !url.hostname.endsWith(".invalid");
  } catch {
    return false;
  }
}

export class OpenAIRealtimeService {
  constructor(
    private readonly baseUrl = OPENAI_REALTIME_BASE_URL,
    private token = "",
  ) {}

  setSessionToken(token: string) {
    this.token = token.trim();
  }

  private headers(): Record<string, string> {
    if (!isBrokerOrigin(this.baseUrl) || !this.token) {
      throw Object.assign(new Error(
        "Configure an HTTPS broker and enter a session token.",
      ), { retryable: false });
    }
    return {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
    };
  }

  async sendMessage(
    request: SendMessageRequest,
    history: Pick<Message, "role" | "content">[] = [],
  ): Promise<SendMessageResponse> {
    const response = await fetch(`${this.baseUrl}/chat`, {
      method: "POST",
      headers: this.headers(),
      body: createChatMessagePayload({
        content: request.content,
        history: boundedLiveHistory(history),
        attachments: request.attachments?.map(({ type, mimeType, dataBase64 }) => ({
          type, mimeType, dataBase64,
        })),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(result?.message || "AI response failed. Please retry."), {
        retryable: result?.retryable === true,
      });
    }
    if (!result?.message || result.message.role !== "assistant" || typeof result.message.content !== "string") {
      throw new Error("The AI service returned an invalid response.");
    }
    return {
      message: {
        id: typeof result.message.id === "string" ? result.message.id : `assistant_${Date.now()}`,
        role: "assistant",
        content: result.message.content,
        status: "sent",
        timestamp: new Date(result.message.timestamp || Date.now()),
      },
    };
  }

  async synthesizeSpeech(request: SynthesizeSpeechRequest): Promise<SynthesizeSpeechResponse> {
    const voice = request.voice || "marin";
    const response = await fetch(`${this.baseUrl}/speech`, {
      method: "POST",
      headers: { ...this.headers(), Accept: "audio/mpeg" },
      body: JSON.stringify({ input: request.input, voice,
        ...(request.instructions ? { instructions: request.instructions } : {}) }),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.message || "Speech synthesis failed.");
    }
    const audio = new Uint8Array(await response.arrayBuffer());
    if (!audio.byteLength) throw new Error("Speech synthesis returned empty audio.");
    const directory = new Directory(Paths.cache, "case-openai-tts");
    directory.create({ idempotent: true, intermediates: true });
    const file = new File(directory, `speech-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
    file.write(audio);
    return { uri: file.uri, voice, contentType: "audio/mpeg" };
  }

  async createSession(
    request: CreateLiveSessionRequest,
  ): Promise<CreateLiveSessionResponse> {
    const { signal, ...body } = request;
    const response = await fetch(`${this.baseUrl}/session`, {
      method: "POST",
      headers: {
        ...this.headers(),
      },
      body: JSON.stringify(body),
      signal,
    });

    const result = (await response.json().catch(() => ({}))) as
      | LiveSessionApiResponse
      | { message?: string; retryable?: boolean };
    if (!response.ok) {
      throw Object.assign(
        new Error(
          "message" in result && result.message
            ? result.message
            : "Voice connection failed. Please retry.",
        ),
        {
          retryable:
            "retryable" in result
              ? result.retryable === true
              : response.status === 429 || response.status >= 500,
        },
      );
    }

    const live = result as LiveSessionApiResponse;
    const sessionId = live.session?.id;
    const sdp = live.transport?.sdp;
    if (!sessionId || !sdp?.startsWith("v=0")) {
      throw Object.assign(new Error("The voice service returned an invalid session."), {
        retryable: true,
      });
    }

    return {
      sessionId,
      sdp,
      model: live.session?.model || live.model || "gpt-live-1",
      voice: live.voice === "cedar" ? "cedar" : "marin",
    };
  }

  async closeSession(): Promise<void> {
    // session.close on the WebRTC data channel finalizes the upstream session.
  }
}

export const openAIRealtimeService = new OpenAIRealtimeService();
