// WILLIAM's Assistant bundle:
// - cordis.patch.yml declares the `williams-assistant` agent preset.
// - this file registers optional Google Gemini media tools (image / video)
//   under the preset scope when the package is loaded as a Host plugin row.
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const name = "williams-gemini-media";
export const inject = ["tools", "workingDirectory"];

const API_BASE = (process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");

function clampInt(value, fallback, min, max) {
  const number = Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback;
  return Math.min(max, Math.max(min, number));
}

async function readApiKey() {
  for (const variable of ["GEMINI_API_KEY", "GOOGLE_API_KEY"]) {
    const value = String(process.env[variable] || "").trim();
    if (value) return value;
  }
  const home = String(process.env.DSH_HOME || process.env.DSHM_HOME || "").trim();
  const candidates = [];
  if (home) candidates.push(join(home, "gemini-api-key"));
  const explicit = String(process.env.GEMINI_API_KEY_FILE || "").trim();
  if (explicit) candidates.push(explicit);
  for (const file of candidates) {
    try {
      const text = (await readFile(file, "utf8")).trim();
      if (text) return text.split(/\r?\n/)[0].trim();
    } catch {
      // not present; try the next candidate
    }
  }
  const where = home ? join(home, "gemini-api-key") : "$DSH_HOME/gemini-api-key";
  throw new Error(
    "No Gemini API key configured. Save the key (one line) to " + where +
    ", or set GEMINI_API_KEY in the Host environment. Create a key at https://aistudio.google.com/apikey.",
  );
}

async function readFalKey() {
  for (const variable of ["FAL_KEY", "FAL_API_KEY"]) {
    const value = String(process.env[variable] || "").trim();
    if (value) return value;
  }
  const home = String(process.env.DSH_HOME || process.env.DSHM_HOME || "").trim();
  const candidates = [];
  if (home) candidates.push(join(home, "fal-api-key"));
  const explicit = String(process.env.FAL_API_KEY_FILE || "").trim();
  if (explicit) candidates.push(explicit);
  for (const file of candidates) {
    try {
      const text = (await readFile(file, "utf8")).trim();
      if (text) return text.split(/\r?\n/)[0].trim();
    } catch {
      // not present; try the next candidate
    }
  }
  const where = home ? join(home, "fal-api-key") : "$DSH_HOME/fal-api-key";
  throw new Error(
    "No fal.ai API key configured. Save the key (one line) to " + where +
    ", or set FAL_KEY in the Host environment. Create a key at https://fal.ai/dashboard/keys.",
  );
}

async function requestWithTimeout(url, init, timeoutMs, parentSignal) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener("abort", abortFromParent, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new Error("Gemini request timed out")), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", abortFromParent);
  }
}

async function requestJson(url, init, timeoutMs, parentSignal) {
  const response = await requestWithTimeout(url, init, timeoutMs, parentSignal);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = (data && data.error && data.error.message) || text.slice(0, 500) || ("HTTP " + response.status);
    const error = new Error("Gemini API error " + response.status + ": " + message);
    error.status = response.status;
    throw error;
  }
  if (data === null) {
    throw new Error("Gemini API returned a non-JSON response: " + text.slice(0, 300));
  }
  return data;
}

function headers(key) {
  return { "Content-Type": "application/json", "x-goog-api-key": key };
}

function modelId(model) {
  return String(model && model.name ? model.name : "").replace(/^models\//, "");
}

function supports(model, method) {
  return !Array.isArray(model.supportedGenerationMethods) || model.supportedGenerationMethods.includes(method);
}

function preferNewest(list) {
  const rank = (m) => {
    const modelName = String(m.name || "");
    let score = 0;
    if (/preview|experimental/i.test(modelName)) score += 4;
    if (/lite/i.test(modelName)) score += 2;
    if (!/pro/i.test(modelName) && /flash/i.test(modelName)) score += 1;
    return score;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || String(b.name).localeCompare(String(a.name)));
}

async function listModels(key, signal) {
  const models = [];
  let pageToken = "";
  for (let page = 0; page < 10; page += 1) {
    const url = API_BASE + "/models?pageSize=1000" + (pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : "");
    const data = await requestJson(url, { headers: { "x-goog-api-key": key } }, 60000, signal);
    if (Array.isArray(data.models)) models.push(...data.models);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return models;
}

async function resolveModel(kind, override, key, signal) {
  if (override) return String(override).replace(/^models\//, "");
  const models = await listModels(key, signal);
  if (kind === "image") {
    const imagen = preferNewest(models.filter((m) => /imagen/i.test(m.name || "") && supports(m, "predict")));
    if (imagen.length > 0) return modelId(imagen[0]);
    const geminiImage = preferNewest(models.filter((m) => /image/i.test(m.name || "") && supports(m, "generateContent")));
    if (geminiImage.length > 0) return modelId(geminiImage[0]);
    throw new Error("No image generation model is available for this API key (expected an Imagen model with predict).");
  }
  const veo = preferNewest(models.filter((m) => /veo/i.test(m.name || "") && supports(m, "predictLongRunning")));
  if (veo.length > 0) return modelId(veo[0]);
  throw new Error("No Veo video generation model is available for this API key (expected a model with predictLongRunning).");
}

async function workspaceDir(ctx, exec) {
  let dir = "";
  const service = ctx.get?.("workingDirectory") || ctx.workingDirectory;
  if (service && typeof service.ensure === "function" && exec && exec.agent) {
    try {
      const ensured = await service.ensure(exec.agent, exec.signal);
      if (typeof ensured === "string" && ensured.trim()) dir = ensured.trim();
    } catch {
      dir = "";
    }
  }
  if (!dir) {
    const fallback = exec && exec.agent && exec.agent.session && exec.agent.session.header && exec.agent.session.header.cwd;
    if (typeof fallback === "string" && fallback.trim()) dir = fallback.trim();
  }
  if (!dir) throw new Error("Cannot determine the session workspace directory. Open a session in a workspace first.");
  await mkdir(dir, { recursive: true });
  return dir;
}

function extensionForMime(mime, fallback) {
  const value = String(mime || "").toLowerCase();
  if (value.includes("png")) return "png";
  if (value.includes("jpeg") || value.includes("jpg")) return "jpg";
  if (value.includes("webp")) return "webp";
  if (value.includes("mp4")) return "mp4";
  if (value.includes("webm")) return "webm";
  if (value.includes("quicktime")) return "mov";
  return fallback;
}

async function saveMedia(dir, prefix, bytes, mime, fallbackExtension, index) {
  const extension = extensionForMime(mime, fallbackExtension);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  let file = join(dir, prefix + "-" + stamp + (index ? "-" + index : "") + "." + extension);
  for (let attempt = 1; attempt < 100; attempt += 1) {
    try {
      await access(file);
      file = join(dir, prefix + "-" + stamp + (index ? "-" + index : "") + "-" + attempt + "." + extension);
    } catch {
      break;
    }
  }
  await writeFile(file, bytes);
  return file;
}

function collectBase64Images(prediction) {
  const images = [];
  if (!prediction || typeof prediction !== "object") return images;
  if (typeof prediction.bytesBase64Encoded === "string" && prediction.bytesBase64Encoded.length > 0) {
    images.push({ data: Buffer.from(prediction.bytesBase64Encoded, "base64"), mime: prediction.mimeType || "image/png" });
  }
  return images;
}

async function generateImage(ctx, args, exec) {
  const key = await readApiKey();
  const prompt = String(args && args.prompt || "").trim();
  if (!prompt) throw new Error("prompt is required");
  const model = await resolveModel("image", args.model, key, exec?.signal);
  const count = clampInt(args.count, 1, 1, 4);
  const dir = await workspaceDir(ctx, exec);
  const images = [];

  if (/imagen/i.test(model)) {
    const parameters = { sampleCount: count };
    if (typeof args.aspectRatio === "string" && args.aspectRatio.trim()) parameters.aspectRatio = args.aspectRatio.trim();
    const data = await requestJson(
      API_BASE + "/models/" + encodeURIComponent(model) + ":predict",
      {
        method: "POST",
        headers: headers(key),
        body: JSON.stringify({ instances: [{ prompt }], parameters }),
      },
      240000,
      exec?.signal,
    );
    for (const prediction of Array.isArray(data.predictions) ? data.predictions : []) {
      images.push(...collectBase64Images(prediction));
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const generationConfig = { responseModalities: ["IMAGE"] };
      if (typeof args.aspectRatio === "string" && args.aspectRatio.trim()) {
        generationConfig.imageConfig = { aspectRatio: args.aspectRatio.trim() };
      }
      const data = await requestJson(
        API_BASE + "/models/" + encodeURIComponent(model) + ":generateContent",
        {
          method: "POST",
          headers: headers(key),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig,
          }),
        },
        240000,
        exec?.signal,
      );
      const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
      for (const part of parts) {
        const inline = part && part.inlineData;
        if (inline && typeof inline.data === "string" && inline.data.length > 0) {
          images.push({ data: Buffer.from(inline.data, "base64"), mime: inline.mimeType || "image/png" });
        }
      }
    }
  }

  if (images.length === 0) {
    throw new Error("Gemini returned no image. Check the model, prompt and any content filters on the API response.");
  }
  const files = [];
  for (let i = 0; i < images.length; i += 1) {
    files.push(await saveMedia(dir, "gemini-image", images[i].data, images[i].mime, "png", i + 1));
  }
  return {
    status: "done",
    files,
    model,
    note: "Generated " + files.length + " image(s) with Google Gemini (" + model + "). Files are in the session workspace.",
  };
}

function findVideoUri(value, depth = 0) {
  if (depth > 10 || value === null || value === undefined) return "";
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value) && /(files\/|:download|alt=media|video)/i.test(value)) return value;
    return "";
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideoUri(item, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof value === "object") {
    const entries = Object.entries(value);
    for (const [key, item] of entries) {
      if (key === "uri" && typeof item === "string" && /^https?:\/\//i.test(item)) return item;
    }
    for (const [, item] of entries) {
      const found = findVideoUri(item, depth + 1);
      if (found) return found;
    }
  }
  return "";
}

async function downloadVideo(url, key, signal) {
  let response = await requestWithTimeout(url, { headers: { "x-goog-api-key": key } }, 300000, signal);
  if (!response.ok && (response.status === 400 || response.status === 401 || response.status === 403)) {
    const alternate = new URL(url);
    alternate.searchParams.set("key", key);
    response = await requestWithTimeout(alternate.href, {}, 300000, signal);
  }
  if (!response.ok) {
    const text = await response.text();
    throw new Error("Video download failed: HTTP " + response.status + " " + text.slice(0, 300));
  }
  const mime = response.headers.get("content-type") || "";
  return { buffer: Buffer.from(await response.arrayBuffer()), mime };
}

async function generateVideo(ctx, args, exec) {
  const key = await readApiKey();
  const dir = await workspaceDir(ctx, exec);
  const prompt = String(args && args.prompt || "").trim();
  let operation = typeof args.operation === "string" ? args.operation.trim() : "";
  let model = typeof args.model === "string" ? args.model.replace(/^models\//, "").trim() : "";

  if (!operation) {
    if (!prompt) throw new Error("prompt is required when starting a video generation");
    model = await resolveModel("video", model, key, exec?.signal);
    const parameters = {};
    if (typeof args.aspectRatio === "string" && args.aspectRatio.trim()) parameters.aspectRatio = args.aspectRatio.trim();
    if (args.durationSeconds !== undefined && args.durationSeconds !== null) {
      parameters.durationSeconds = clampInt(args.durationSeconds, 8, 1, 30);
    }
    const started = await requestJson(
      API_BASE + "/models/" + encodeURIComponent(model) + ":predictLongRunning",
      {
        method: "POST",
        headers: headers(key),
        body: JSON.stringify({ instances: [{ prompt }], parameters }),
      },
      120000,
      exec?.signal,
    );
    operation = typeof started.name === "string" ? started.name : "";
    if (!operation) throw new Error("Veo did not return an operation name: " + JSON.stringify(started).slice(0, 300));
    if (started.done && started.response) {
      return finishVideo(started.response, dir, model, operation);
    }
  }

  const waitSeconds = clampInt(args.waitSeconds, 150, 5, 480);
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const operationState = await requestJson(
      API_BASE + "/" + operation,
      { headers: { "x-goog-api-key": key } },
      60000,
      exec?.signal,
    );
    if (operationState.error) {
      throw new Error("Veo operation failed: " + JSON.stringify(operationState.error).slice(0, 500));
    }
    if (operationState.done) {
      return finishVideo(operationState.response || {}, dir, model, operation);
    }
    if (Date.now() + 5000 > deadline) {
      return {
        status: "pending",
        files: [],
        model,
        operation,
        note: "Video generation is still running. Call gemini_generate_video again with the same operation (and waitSeconds) to continue polling; the prompt is not needed.",
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

async function finishVideo(response, dir, model, operation) {
  const uri = findVideoUri(response);
  if (!uri) throw new Error("Veo finished but returned no video URI: " + JSON.stringify(response).slice(0, 400));
  const key = await readApiKey();
  const { buffer, mime } = await downloadVideo(uri, key, undefined);
  const file = await saveMedia(dir, "gemini-video", buffer, mime, "mp4", 0);
  return {
    status: "done",
    files: [file],
    model: model || "",
    operation,
    note: "Generated video with Google Gemini Veo (" + (model || "auto") + "). File is in the session workspace.",
  };
}

const FAL_QUEUE = "https://queue.fal.run";

async function falGenerateVideo(ctx, args, exec) {
  const key = await readFalKey();
  const dir = await workspaceDir(ctx, exec);
  let state = null;
  if (typeof args.operation === "string" && args.operation.trim()) {
    try {
      state = JSON.parse(args.operation);
      if (!state || typeof state.statusUrl !== "string" || typeof state.responseUrl !== "string" || typeof state.model !== "string") {
        throw new Error("missing fields");
      }
    } catch {
      throw new Error("operation must be the JSON string returned by an earlier pending fal.ai call");
    }
  }
  const model = state ? state.model
    : (typeof args.model === "string" && args.model.trim() ? args.model.trim() : "fal-ai/veo3.1/fast");

  if (!state) {
    const prompt = String(args.prompt || "").trim();
    if (!prompt) throw new Error("prompt is required when starting a video generation");
    const input = { prompt };
    if (typeof args.aspectRatio === "string" && args.aspectRatio.trim()) input.aspect_ratio = args.aspectRatio.trim();
    if (args.durationSeconds !== undefined && args.durationSeconds !== null) {
      if (model === "fal-ai/veo3.1/fast") {
        const allowed = [4, 6, 8];
        if (!allowed.includes(Number(args.durationSeconds))) {
          throw new Error("The Veo 3.1 Fast model accepts durationSeconds 4, 6 or 8");
        }
      }
      input.duration = String(clampInt(args.durationSeconds, 8, 1, 30)) + "s";
    }
    if (typeof args.resolution === "string" && args.resolution.trim()) input.resolution = args.resolution.trim();
    input.generate_audio = args.generateAudio === true;
    const started = await requestJson(
      FAL_QUEUE + "/" + model,
      {
        method: "POST",
        headers: { Authorization: "Key " + key, "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      120000,
      exec?.signal,
    );
    const requestId = started.request_id || started.requestId || "";
    const statusUrl = typeof started.status_url === "string" && started.status_url
      ? started.status_url
      : (requestId ? FAL_QUEUE + "/" + model + "/requests/" + encodeURIComponent(requestId) + "/status" : "");
    const responseUrl = typeof started.response_url === "string" && started.response_url
      ? started.response_url
      : (requestId ? FAL_QUEUE + "/" + model + "/requests/" + encodeURIComponent(requestId) : "");
    if (!statusUrl || !responseUrl) {
      throw new Error("fal.ai returned no request id: " + JSON.stringify(started).slice(0, 300));
    }
    state = { model, requestId, statusUrl, responseUrl };
  }

  const waitSeconds = clampInt(args.waitSeconds, 150, 5, 480);
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const statusData = await requestJson(
      state.statusUrl,
      { headers: { Authorization: "Key " + key } },
      60000,
      exec?.signal,
    );
    const status = String(statusData.status || "").toUpperCase();
    if (status === "COMPLETED") {
      const output = await requestJson(
        state.responseUrl,
        { headers: { Authorization: "Key " + key } },
        120000,
        exec?.signal,
      );
      const uri = findVideoUri(output) || (output && output.video && typeof output.video.url === "string" ? output.video.url : "");
      if (!uri) throw new Error("fal.ai finished without a video URL: " + JSON.stringify(output).slice(0, 400));
      const response = await requestWithTimeout(uri, {}, 300000, exec?.signal);
      if (!response.ok) throw new Error("Video download failed: HTTP " + response.status);
      const mime = response.headers.get("content-type") || "video/mp4";
      const bytes = Buffer.from(await response.arrayBuffer());
      const file = await saveMedia(dir, "fal-video", bytes, mime, "mp4", 0);
      return {
        status: "done",
        files: [file],
        model: state.model,
        operation: "",
        note: "Generated video with fal.ai (" + state.model + "). File is in the session workspace.",
      };
    }
    if (status === "FAILED" || status === "ERROR" || status === "CANCELLED") {
      throw new Error("fal.ai request " + status + ": " + JSON.stringify(statusData).slice(0, 500));
    }
    if (Date.now() + 5000 > deadline) {
      return {
        status: "pending",
        files: [],
        model: state.model,
        operation: JSON.stringify(state),
        note: "fal.ai video generation is still running. Call fal_generate_video again with the same operation to continue polling; the prompt is not needed.",
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

function imageParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      prompt: { type: "string", description: "What to generate or edit, in the user's language." },
      aspectRatio: { type: "string", description: "Optional aspect ratio such as 1:1, 16:9, 9:16, 4:3 or 3:4." },
      count: { type: "integer", minimum: 1, maximum: 4, description: "Number of images (default 1, max 4)." },
      model: { type: "string", description: "Optional Gemini image model id; omit to auto-select Imagen/Gemini image model." },
    },
    required: ["prompt"],
  };
}

function videoParameters() {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      prompt: { type: "string", description: "Video description. Required when starting; omit when continuing an operation." },
      operation: { type: "string", description: "Operation name returned by an earlier pending call, to continue polling." },
      aspectRatio: { type: "string", description: "Optional aspect ratio such as 16:9 or 9:16." },
      durationSeconds: { type: "integer", minimum: 1, maximum: 30, description: "Optional requested duration in seconds." },
      waitSeconds: { type: "integer", minimum: 5, maximum: 480, description: "How long to wait for completion before returning pending (default 150)." },
      model: { type: "string", description: "Optional Veo model id; omit to auto-select." },
    },
  };
}

const mediaOutputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    status: { type: "string", enum: ["done", "pending"] },
    files: { type: "array", items: { type: "string" } },
    model: { type: "string" },
    operation: { type: "string" },
    note: { type: "string" },
  },
  required: ["status", "files", "model"],
};

function mediaRender(args, value) {
  const lines = [String(value.note || "")];
  if (Array.isArray(value.files) && value.files.length > 0) {
    lines.push("Files:", ...value.files.map((file) => "- " + file));
  }
  if (value.operation) lines.push("Operation: " + value.operation);
  return [{ type: "text", text: lines.filter(Boolean).join("\n") }];
}

export function apply(ctx) {
  ctx.tools.register({
    name: "gemini_generate_image",
    description:
      "Generate images from a text prompt with the Google Gemini API (Imagen or Gemini image model, auto-selected). " +
      "Saves image files in the session workspace and returns their paths. Requires a Gemini API key in DSH_HOME/gemini-api-key " +
      "or GEMINI_API_KEY. Usage is billed by Google per image.",
    parameters: imageParameters(),
    output: { schema: mediaOutputSchema, render: mediaRender },
    timeoutMs: 300000,
    async execute(args, exec) {
      return generateImage(ctx, args, exec);
    },
  });
  ctx.tools.register({
    name: "gemini_generate_video",
    description:
      "Generate a short video from a text prompt with the Google Gemini API Veo models. Starts a long-running operation, " +
      "polls until it finishes or the wait budget runs out, and saves the MP4 in the session workspace. If the result is " +
      "pending, call again with the returned operation to keep waiting. Requires a Gemini API key in DSH_HOME/gemini-api-key " +
      "or GEMINI_API_KEY. Usage is billed by Google per second of video.",
    parameters: videoParameters(),
    output: { schema: mediaOutputSchema, render: mediaRender },
    timeoutMs: 600000,
    async execute(args, exec) {
      return generateVideo(ctx, args, exec);
    },
  });
  ctx.tools.register({
    name: "fal_generate_video",
    description:
      "Generate a short video with fal.ai (default fal-ai/veo3.1/fast, Veo 3.1 Fast text-to-video). Uses the fal queue API, " +
      "polls until done or the wait budget expires, downloads the MP4 into the session workspace and returns its path. " +
      "A pending result carries an opaque operation string to resume polling. Requires a fal.ai key in DSH_HOME/fal-api-key " +
      "or FAL_KEY. fal bills per second of video; audio generation costs more.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        prompt: { type: "string", description: "Video description. Required when starting; omit when resuming with operation." },
        operation: { type: "string", description: "Opaque operation string from an earlier pending fal_generate_video result." },
        model: { type: "string", description: "fal.ai endpoint id (default fal-ai/veo3.1/fast). Other text-to-video endpoints may accept different inputs." },
        aspectRatio: { type: "string", enum: ["16:9", "9:16"], description: "Aspect ratio for the default Veo model." },
        durationSeconds: { type: "integer", minimum: 1, maximum: 30, description: "For Veo 3.1 Fast use 4, 6 or 8 seconds (default 8)." },
        resolution: { type: "string", enum: ["720p", "1080p", "4k"], description: "Resolution for the default Veo model (4k costs more)." },
        generateAudio: { type: "boolean", description: "Generate audio with the default Veo model (costs more, default false)." },
        waitSeconds: { type: "integer", minimum: 5, maximum: 480, description: "How long to poll before returning pending (default 150)." },
      },
    },
    output: { schema: mediaOutputSchema, render: mediaRender },
    timeoutMs: 600000,
    async execute(args, exec) {
      return falGenerateVideo(ctx, args, exec);
    },
  });
}
