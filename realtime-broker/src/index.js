const DEFAULT_MODEL = "gpt-live-1"
const DEFAULT_VOICE = "marin"
const MAX_SDP_BYTES = 256 * 1024
const MAX_HISTORY_BYTES = 6000
const MAX_TEXT_BYTES = 16 * 1024
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

// Only file-picker JPEG/PNG images may reach the model; captured audio is never accepted.
function imageInputs(attachments = []) {
  if (!Array.isArray(attachments) || attachments.length > 1) return null
  const inputs = []
  for (const image of attachments) {
    if (!image || image.type !== "image" || !["image/jpeg", "image/png"].includes(image.mimeType)
      || typeof image.dataBase64 !== "string" || !image.dataBase64.length
      || image.dataBase64.length > 4 * Math.ceil(MAX_IMAGE_BYTES / 3)
      || image.dataBase64.length % 4 !== 0
      || /[^A-Za-z0-9+/=]/.test(image.dataBase64)) return null
    let data
    try { data = atob(image.dataBase64) } catch { return null }
    if (data.length > MAX_IMAGE_BYTES
      || (image.mimeType === "image/jpeg" ? !data.startsWith("\xff\xd8\xff")
        : !data.startsWith("\x89PNG\r\n\x1a\n"))) return null
    inputs.push({ type: "input_image", image_url: `data:${image.mimeType};base64,${image.dataBase64}` })
  }
  return inputs
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  })
}

function authorized(request, token) {
  if (typeof token !== "string" || !/^[!-~]{32,256}$/.test(token) || token.startsWith("sk-")) return false
  return request.headers.get("authorization") === `Bearer ${token}`
}

function validHistory(history) {
  return Array.isArray(history)
    && history.length <= 128
    && new TextEncoder().encode(JSON.stringify(history)).byteLength <= MAX_HISTORY_BYTES
    && history.every(item => item && ["user", "assistant"].includes(item.role)
      && typeof item.content === "string" && item.content.trim())
}

function outputText(response) {
  if (typeof response?.output_text === "string" && response.output_text.trim()) {
    return response.output_text.trim()
  }
  return (response?.output || [])
    .filter(item => item?.type === "message" && item.role === "assistant")
    .flatMap(item => item.content || [])
    .filter(item => item?.type === "output_text" && typeof item.text === "string")
    .map(item => item.text)
    .join("")
    .trim()
}

async function createTextResponse(body, env, fetchImpl) {
  if (!env.OPENAI_API_KEY) {
    return json({ message: "AI service is not configured", retryable: false }, 503)
  }
  const content = typeof body?.content === "string" ? body.content.trim() : ""
  const history = body?.history || []
  const images = imageInputs(body?.attachments)
  const size = new TextEncoder().encode(JSON.stringify({ content, history })).byteLength
  if (!content || size > MAX_TEXT_BYTES || !validHistory(history) || !images) {
    return json({ message: "Invalid chat request", retryable: false }, 400)
  }

  let upstream
  try {
    upstream = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
        ...(body.safetyIdentifier
          ? { "OpenAI-Safety-Identifier": String(body.safetyIdentifier).slice(0, 200) }
          : {}),
      },
      body: JSON.stringify({
        model: env.OPENAI_TEXT_MODEL || "gpt-5.4-mini",
        instructions: env.OPENAI_TEXT_INSTRUCTIONS || "You are Case, a concise, helpful personal AI assistant.",
        input: [...history, { role: "user", content: images.length
          ? [{ type: "input_text", text: content }, ...images] : content }],
        store: false,
      }),
    })
  } catch {
    return json({ message: "AI service is temporarily unavailable", retryable: true }, 502)
  }
  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {})
    return json({
      message: upstream.status === 429 ? "AI service is busy. Please retry shortly." : "AI response failed",
      retryable: upstream.status === 429 || upstream.status >= 500,
    }, upstream.status === 429 ? 429 : 502)
  }
  const result = await upstream.json()
  const contentOut = outputText(result)
  if (!contentOut) return json({ message: "AI returned an empty response", retryable: true }, 502)
  return json({
    message: {
      id: typeof result.id === "string" ? result.id : `assistant_${Date.now()}`,
      content: contentOut,
      role: "assistant",
      timestamp: new Date().toISOString(),
      status: "sent",
    },
  })
}

async function createSpeech(body, env, fetchImpl) {
  if (!env.OPENAI_API_KEY) return json({ message: "Speech service is not configured", retryable: false }, 503)
  if (!body || typeof body.input !== "string" || !body.input.trim() || body.input.length > 4096
    || (body.voice !== undefined && !["marin", "cedar"].includes(body.voice))
    || (body.instructions !== undefined && (typeof body.instructions !== "string" || body.instructions.length > 2000))) {
    return json({ message: "Invalid speech request", retryable: false }, 400)
  }
  try {
    const response = await fetchImpl("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts", input: body.input,
        voice: body.voice || "marin", response_format: "mp3",
        ...(body.instructions ? { instructions: body.instructions } : {}) }),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      return json({ message: "Speech synthesis failed", retryable: response.status === 429 || response.status >= 500 },
        response.status === 429 ? 429 : 502)
    }
    return new Response(response.body, {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
    })
  } catch {
    return json({ message: "Speech service is temporarily unavailable", retryable: true }, 502)
  }
}

function buildSession(body, env) {
  const history = body.history || []
  return {
    model: env.OPENAI_LIVE_MODEL || DEFAULT_MODEL,
    instructions: env.OPENAI_LIVE_INSTRUCTIONS || "Be concise, helpful, and conversational.",
    input: history.map(({ role, content }) => ({
      type: "message",
      role,
      content: [{ type: role === "assistant" ? "output_text" : "input_text", text: content }],
    })),
    audio: { output: { voice: env.OPENAI_LIVE_VOICE || DEFAULT_VOICE } },
    store: false,
    client: {
      data_channel: {
        allowed_client_events: ["session.close"],
        allowed_server_events: [
          "session.started",
          "session.closed",
          "session.input_transcript.delta",
          "session.output_transcript.delta",
          "session.usage.updated",
          "error",
        ].map(type => ({ type })),
      },
    },
  }
}

// Enforce limits while reading, including when Content-Length is absent.
async function readBoundedJson(request, limit) {
  const reader = request.body?.getReader()
  if (!reader) throw new Error("Missing body")
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let text = ""
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        await reader.cancel()
        return undefined
      }
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } finally {
    reader.releaseLock()
  }
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  const url = new URL(request.url)
  if (request.method !== "POST" || !["/session", "/chat", "/speech"].includes(url.pathname)) {
    return json({ message: "Not found" }, 404)
  }
  if (!authorized(request, env.CASE_REALTIME_TOKEN)) {
    return json({ message: "Unauthorized", retryable: false }, 401)
  }
  const limit = url.pathname === "/chat" ? 7 * 1024 * 1024
    : url.pathname === "/speech" ? 64 * 1024 : 512 * 1024
  let body
  try {
    body = await readBoundedJson(request, limit)
  } catch {
    return json({ message: "Invalid JSON", retryable: false }, 400)
  }
  if (body === undefined) return json({ message: "Request too large", retryable: false }, 413)
  if (url.pathname === "/chat") return createTextResponse(body, env, fetchImpl)
  if (url.pathname === "/speech") return createSpeech(body, env, fetchImpl)
  if (!env.OPENAI_API_KEY) {
    return json({ message: "Voice service is not configured", retryable: false }, 503)
  }
  const sdpBytes = typeof body?.sdp === "string"
    ? new TextEncoder().encode(body.sdp).byteLength
    : 0
  if (!body || typeof body.sdp !== "string" || !body.sdp.trimStart().startsWith("v=0")
    || sdpBytes > MAX_SDP_BYTES || !validHistory(body.history || [])) {
    return json({ message: "Invalid Live session request", retryable: false }, 400)
  }

  let upstream
  try {
    upstream = await fetchImpl("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
        ...(body.safetyIdentifier
          ? { "OpenAI-Safety-Identifier": String(body.safetyIdentifier).slice(0, 200) }
          : {}),
      },
      body: JSON.stringify({
        session: buildSession(body, env),
        transport: { type: "webrtc", sdp: body.sdp.trimStart() },
      }),
    })
  } catch {
    return json({ message: "Voice service is temporarily unavailable", retryable: true }, 502)
  }

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => {})
    return json({
      message: upstream.status === 429
        ? "Voice service is busy. Please retry shortly."
        : "Voice session creation failed",
      retryable: upstream.status === 429 || upstream.status >= 500,
    }, upstream.status === 429 ? 429 : 502)
  }

  const result = await upstream.json()
  if (typeof result?.session?.id !== "string"
    || typeof result?.transport?.sdp !== "string"
    || !result.transport.sdp.startsWith("v=0")) {
    return json({ message: "Voice service returned an invalid session", retryable: true }, 502)
  }
  return json({
    session: { id: result.session.id, model: result.session.model },
    transport: { sdp: result.transport.sdp },
    model: result.session.model || env.OPENAI_LIVE_MODEL || DEFAULT_MODEL,
    voice: env.OPENAI_LIVE_VOICE || DEFAULT_VOICE,
  }, 201)
}

export default { fetch: (request, env) => handleRequest(request, env) }
