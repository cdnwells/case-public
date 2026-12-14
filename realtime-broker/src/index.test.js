import assert from "node:assert/strict"
import test from "node:test"
import { readFileSync } from "node:fs"
import { handleRequest } from "./index.js"

const testToken = "mock".repeat(12)
const env = { OPENAI_API_KEY: "openai-key", CASE_REALTIME_TOKEN: testToken }
const request = (body, token = testToken, path = "/session") => new Request(`https://broker.test${path}`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify(body),
})

test("rejects requests without the broker credential", async () => {
  const response = await handleRequest(request({ sdp: "v=0\r\n" }, "wrong"), env)
  assert.equal(response.status, 401)
})

test("creates an OpenAI Live WebRTC session without exposing the project key", async () => {
  let captured
  const response = await handleRequest(request({
    sdp: "v=0\r\n",
    history: [{ role: "user", content: "Hello" }],
  }), env, async (url, options) => {
    captured = { url, options }
    return new Response(JSON.stringify({
      session: { id: "live_123", model: "gpt-live-1" },
      transport: { sdp: "v=0\r\nanswer" },
    }), { status: 201, headers: { "Content-Type": "application/json" } })
  })

  assert.equal(response.status, 201)
  assert.equal(captured.url, "https://api.openai.com/v1/live/sessions")
  assert.equal(captured.options.headers.Authorization, "Bearer openai-key")
  const upstream = JSON.parse(captured.options.body)
  assert.equal(upstream.transport.type, "webrtc")
  assert.equal(upstream.session.store, false)
  assert.equal(upstream.session.input[0].content[0].text, "Hello")
  assert.equal(JSON.stringify(await response.json()).includes("openai-key"), false)
})

test("does not reflect an upstream error body", async () => {
  const response = await handleRequest(request({ sdp: "v=0\r\n" }), env,
    async () => new Response("secret upstream details", { status: 401 }))
  assert.equal(response.status, 502)
  assert.equal((await response.text()).includes("secret upstream details"), false)
})

test("creates a stateless Responses API chat reply", async () => {
  let captured
  const response = await handleRequest(request({
    content: "What did I just say?",
    history: [{ role: "user", content: "My name is Sanghyuk." }],
  }, testToken, "/chat"), env, async (url, options) => {
    captured = { url, options }
    return new Response(JSON.stringify({
      id: "resp_123",
      output: [{ type: "message", role: "assistant", content: [
        { type: "output_text", text: "Your name is Sanghyuk." },
      ] }],
    }), { status: 200, headers: { "Content-Type": "application/json" } })
  })
  assert.equal(response.status, 200)
  assert.equal(captured.url, "https://api.openai.com/v1/responses")
  const upstream = JSON.parse(captured.options.body)
  assert.equal(upstream.store, false)
  assert.deepEqual(upstream.input.at(-1), { role: "user", content: "What did I just say?" })
  assert.equal((await response.json()).message.content, "Your name is Sanghyuk.")
})

test("chat rejects empty prompts and never reflects upstream errors", async () => {
  assert.equal((await handleRequest(request({ content: "" }, testToken, "/chat"), env)).status, 400)
  const response = await handleRequest(request({ content: "Hello" }, testToken, "/chat"), env,
    async () => new Response("sensitive upstream body", { status: 403 }))
  assert.equal(response.status, 502)
  assert.equal((await response.text()).includes("sensitive upstream body"), false)
})

test("local JPEG and PNG attachments reach Responses as image inputs", async () => {
  for (const [name, mimeType] of [["visible-object.jpg", "image/jpeg"], ["store-receipt.png", "image/png"]]) {
    const dataBase64 = readFileSync(new URL(`../../android/test-fixtures/${name}`, import.meta.url)).toString("base64")
    let upstream
    const response = await handleRequest(request({ content: "Describe this image", attachments: [
      { type: "image", mimeType, dataBase64 },
    ] }, testToken, "/chat"), env, async (_url, options) => {
      upstream = JSON.parse(options.body)
      return Response.json({ id: "image-reply", output_text: "An image description" })
    })
    assert.equal(response.status, 200)
    assert.deepEqual(upstream.input.at(-1).content, [
      { type: "input_text", text: "Describe this image" },
      { type: "input_image", image_url: `data:${mimeType};base64,${dataBase64}` },
    ])
  }
})

test("rejects Drive files, audio, oversized images, and malformed image payloads before contacting OpenAI", async () => {
  const invalid = [
    { type: "drive-file", driveFileId: "old-drive-file" },
    { type: "audio", mimeType: "audio/wav", dataBase64: "UklGRg==" },
    { type: "image", mimeType: "image/jpeg", dataBase64: "not base64" },
    { type: "image", mimeType: "image/png", dataBase64: "aGVsbG8=" },
    { type: "image", mimeType: "image/jpeg", dataBase64: "/9j/" + "AAAA".repeat(2 * 1024 * 1024) },
  ]
  for (const attachment of invalid) {
    const response = await handleRequest(request({ content: "Describe this", attachments: [attachment] }, testToken, "/chat"),
      env, () => { assert.fail("invalid attachments must not reach OpenAI") })
    assert.equal(response.status, attachment.dataBase64?.length > 7 * 1024 * 1024 ? 413 : 400)
  }
})

test("speech authenticates the app and streams MP3 without exposing the OpenAI key", async () => {
  assert.equal((await handleRequest(request({ input: "Hello" }, "wrong", "/speech"), env)).status, 401)
  let upstream
  const response = await handleRequest(request({ input: "Hello", voice: "cedar" }, testToken, "/speech"), env,
    async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/audio/speech")
      assert.equal(options.headers.Authorization, "Bearer openai-key")
      upstream = JSON.parse(options.body)
      return new Response(new Uint8Array([73, 68, 51]))
    })
  assert.equal(response.headers.get("content-type"), "audio/mpeg")
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.equal(upstream.voice, "cedar")
  assert.equal(upstream.response_format, "mp3")
  assert.equal(await response.text(), "ID3")
})

test("speech rejects invalid input and hides upstream failures", async () => {
  for (const body of [{ input: "" }, { input: "x".repeat(4097) }, { input: "Hello", voice: "invalid" }]) {
    const response = await handleRequest(request(body, testToken, "/speech"), env,
      () => { assert.fail("invalid speech must not reach OpenAI") })
    assert.equal(response.status, 400)
  }
  const response = await handleRequest(request({ input: "Hello" }, testToken, "/speech"), env,
    async () => new Response("secret upstream failure", { status: 429 }))
  assert.equal(response.status, 429)
  assert.equal((await response.text()).includes("secret upstream"), false)
})

test("all routes reject a missing or weak broker secret", async () => {
  for (const path of ["/speech", "/chat", "/session"]) {
    for (const token of ["", "short"]) {
      const response = await handleRequest(request({}, token, path), { ...env, CASE_REALTIME_TOKEN: token })
      assert.equal(response.status, 401)
    }
  }
})

test("limits streamed bodies without trusting Content-Length", async () => {
  for (const path of ["/speech", "/session"]) {
    const oversized = request({ input: "x".repeat(600000) }, testToken, path)
    assert.equal(oversized.headers.has("content-length"), false)
    const response = await handleRequest(oversized, env, () => assert.fail("unexpected request"))
    assert.equal(response.status, 413)
  }
})
