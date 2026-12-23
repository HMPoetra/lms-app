export type FreeLlmProviderId =
  | "ollama"
  | "groq"
  | "gemini"
  | "openrouter"
  | "huggingface"
  | "custom"
  | "pollinations";

export interface FreeLlmStatusSnapshot {
  connected: boolean;
  provider: FreeLlmProviderId | "rag_fallback";
  label: string;
  model: string;
  mode: "configured" | "local_ollama" | "keyless_fallback" | "rag_only";
  configuredProviders: FreeLlmProviderId[];
}

export interface FreeLlmChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface FreeLlmReply {
  text: string;
  provider: FreeLlmProviderId;
  providerLabel: string;
  model: string;
}

const DEFAULT_TIMEOUT_MS = 9500;
let lastOllamaProbeAt = 0;
let lastOllamaHealthy = false;
let lastOllamaDetectedModel = "";

function isValidHttpOrHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isStrictLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

function cleanLlmOutput(raw: string | undefined | null): string | null {
  const txt = String(raw || "").trim();
  if (txt.length < 8) return null;
  if (
    /Free limit reached|enter\.pollinations\.ai|Invalid model or alias|A valid API key is required|<!doctype html|<html/i.test(
      txt
    )
  ) {
    return null;
  }
  return txt;
}

function getConfiguredProvidersList(): FreeLlmProviderId[] {
  const list: FreeLlmProviderId[] = [];
  const ollamaUrl = (process.env.LOCAL_LLM_BASE_URL || process.env.OLLAMA_BASE_URL || "").trim();
  if (ollamaUrl && isStrictLoopbackUrl(ollamaUrl)) list.push("ollama");
  if ((process.env.GROQ_API_KEY || "").trim()) list.push("groq");
  if ((process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "").trim()) {
    list.push("gemini");
  }
  if ((process.env.OPENROUTER_API_KEY || "").trim()) list.push("openrouter");
  if ((process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || "").trim()) {
    list.push("huggingface");
  }
  if ((process.env.FREE_LLM_API_URL || "").trim()) list.push("custom");
  if ((process.env.POLLINATIONS_API_KEY || "").trim()) list.push("pollinations");
  return list;
}

export function getFreeLlmStatus(): FreeLlmStatusSnapshot {
  const configured = getConfiguredProvidersList();
  const explicit = (process.env.FREE_LLM_PROVIDER || "").trim().toLowerCase();
  if (explicit === "none") {
    return {
      connected: false,
      provider: "rag_fallback",
      label: "Mode Basis Pengetahuan Lokal",
      model: "local-rag",
      mode: "rag_only",
      configuredProviders: configured,
    };
  }

  const primary = configured[0];
  if (primary === "ollama") {
    return {
      connected: true,
      provider: "ollama",
      label: "Ollama Lokal (Gratis)",
      model: process.env.LOCAL_LLM_MODEL || process.env.OLLAMA_MODEL || "llama3.2",
      mode: "local_ollama",
      configuredProviders: configured,
    };
  }
  if (primary === "groq") {
    return {
      connected: true,
      provider: "groq",
      label: "Groq Free LLM",
      model: process.env.GROQ_MODEL || "llama-3.1-8b-instant",
      mode: "configured",
      configuredProviders: configured,
    };
  }
  if (primary === "gemini") {
    return {
      connected: true,
      provider: "gemini",
      label: "Google Gemini Free",
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      mode: "configured",
      configuredProviders: configured,
    };
  }
  if (primary === "openrouter") {
    return {
      connected: true,
      provider: "openrouter",
      label: "OpenRouter (:free)",
      model: process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
      mode: "configured",
      configuredProviders: configured,
    };
  }
  if (primary === "huggingface") {
    return {
      connected: true,
      provider: "huggingface",
      label: "Hugging Face Free",
      model: process.env.HF_MODEL || "Qwen/Qwen2.5-7B-Instruct",
      mode: "configured",
      configuredProviders: configured,
    };
  }
  if (primary === "custom") {
    return {
      connected: true,
      provider: "custom",
      label: "LLM Gratis Kustom",
      model: process.env.FREE_LLM_MODEL || "default",
      mode: "configured",
      configuredProviders: configured,
    };
  }
  if (primary === "pollinations") {
    return {
      connected: true,
      provider: "pollinations",
      label: "Pollinations AI",
      model: process.env.POLLINATIONS_MODEL || "openai",
      mode: "configured",
      configuredProviders: configured,
    };
  }

  if (lastOllamaHealthy) {
    return {
      connected: true,
      provider: "ollama",
      label: "Ollama Lokal (Auto)",
      model: lastOllamaDetectedModel || "llama3.2",
      mode: "local_ollama",
      configuredProviders: ["ollama"],
    };
  }

  const allowKeyless = process.env.FREE_LLM_ALLOW_KEYLESS !== "false";
  if (allowKeyless) {
    return {
      connected: true,
      provider: "pollinations",
      label: "LLM Gratis (Keyless + RAG)",
      model: "pollinations-free",
      mode: "keyless_fallback",
      configuredProviders: configured,
    };
  }

  return {
    connected: false,
    provider: "rag_fallback",
    label: "RAG Lokal Megaversity",
    model: "local-rag",
    mode: "rag_only",
    configuredProviders: configured,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function detectLocalOllamaUrlAndModel(): Promise<{ url: string; model: string } | null> {
  const explicitUrl = (process.env.LOCAL_LLM_BASE_URL || process.env.OLLAMA_BASE_URL || "").trim();
  const explicitModel = (process.env.LOCAL_LLM_MODEL || process.env.OLLAMA_MODEL || "").trim();
  if (explicitUrl) {
    if (!isStrictLoopbackUrl(explicitUrl)) return null;
    return { url: explicitUrl.replace(/\/$/, ""), model: explicitModel || "llama3.2" };
  }

  if (process.env.OLLAMA_AUTO_DETECT === "false") return null;

  const now = Date.now();
  if (now - lastOllamaProbeAt < 60_000) {
    if (!lastOllamaHealthy) return null;
    return {
      url: "http://127.0.0.1:11434",
      model: explicitModel || lastOllamaDetectedModel || "llama3.2",
    };
  }

  lastOllamaProbeAt = now;
  try {
    const res = await fetchWithTimeout("http://127.0.0.1:11434/api/tags", { method: "GET" }, 700);
    if (!res.ok) {
      lastOllamaHealthy = false;
      return null;
    }
    const data = (await res.json().catch(() => ({}))) as {
      models?: Array<{ name?: string }>;
    };
    const firstModel = data.models?.[0]?.name?.trim() || "";
    if (!firstModel && !explicitModel) {
      lastOllamaHealthy = false;
      return null;
    }
    lastOllamaHealthy = true;
    lastOllamaDetectedModel = firstModel;
    return {
      url: "http://127.0.0.1:11434",
      model: explicitModel || firstModel || "llama3.2",
    };
  } catch {
    lastOllamaHealthy = false;
    return null;
  }
}

async function callOllamaProvider(params: {
  systemPrompt: string;
  userPrompt: string;
  history?: FreeLlmChatTurn[];
}): Promise<FreeLlmReply | null> {
  const detected = await detectLocalOllamaUrlAndModel();
  if (!detected) return null;

  const messages = [
    { role: "system", content: params.systemPrompt },
    ...(params.history || []).slice(-4).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: params.userPrompt },
  ];

  try {
    const chatRes = await fetchWithTimeout(`${detected.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: detected.model,
        messages,
        stream: false,
        options: { temperature: 0.15 },
      }),
    });
    if (chatRes.ok) {
      const json = (await chatRes.json().catch(() => ({}))) as {
        message?: { content?: string };
        response?: string;
      };
      const cleaned = cleanLlmOutput(json.message?.content || json.response);
      if (cleaned) {
        return {
          text: cleaned,
          provider: "ollama",
          providerLabel: "Ollama Lokal (Gratis)",
          model: detected.model,
        };
      }
    }
  } catch {
    // Fallback to /api/generate below
  }

  try {
    const genRes = await fetchWithTimeout(`${detected.url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: detected.model,
        system: params.systemPrompt,
        prompt: params.userPrompt,
        stream: false,
        options: { temperature: 0.15 },
      }),
    });
    if (!genRes.ok) return null;
    const json = (await genRes.json().catch(() => ({}))) as { response?: string };
    const cleaned = cleanLlmOutput(json.response);
    return cleaned
      ? {
          text: cleaned,
          provider: "ollama",
          providerLabel: "Ollama Lokal (Gratis)",
          model: detected.model,
        }
      : null;
  } catch {
    return null;
  }
}

async function callOpenAiCompatibleProvider(params: {
  provider: FreeLlmProviderId;
  providerLabel: string;
  endpointUrl: string;
  apiKey?: string;
  model: string;
  extraHeaders?: Record<string, string>;
  systemPrompt: string;
  userPrompt: string;
  history?: FreeLlmChatTurn[];
}): Promise<FreeLlmReply | null> {
  if (!isValidHttpOrHttpsUrl(params.endpointUrl)) return null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(params.extraHeaders || {}),
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const messages = [
    { role: "system", content: params.systemPrompt },
    ...(params.history || []).slice(-4).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: params.userPrompt },
  ];

  try {
    const res = await fetchWithTimeout(params.endpointUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: params.model,
        messages,
        temperature: 0.15,
        max_tokens: 900,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const cleaned = cleanLlmOutput(json.choices?.[0]?.message?.content);
    if (!cleaned) return null;
    return {
      text: cleaned,
      provider: params.provider,
      providerLabel: params.providerLabel,
      model: params.model,
    };
  } catch {
    return null;
  }
}

async function callGeminiFreeProvider(params: {
  systemPrompt: string;
  userPrompt: string;
  history?: FreeLlmChatTurn[];
}): Promise<FreeLlmReply | null> {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || "").trim();
  if (!apiKey) return null;
  const explicitModel = (process.env.GEMINI_MODEL || "").trim();
  const candidateModels = explicitModel
    ? [explicitModel]
    : ["gemini-2.5-flash", "gemini-2.0-flash"];

  const contents = [
    ...(params.history || []).slice(-4).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    })),
    { role: "user", parts: [{ text: params.userPrompt }] },
  ];

  for (const model of candidateModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      const res = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.15,
            maxOutputTokens: 900,
          },
        }),
      });
      if (!res.ok) continue;
      const json = (await res.json().catch(() => ({}))) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim();
      const cleaned = cleanLlmOutput(rawText);
      if (!cleaned) continue;
      return {
        text: cleaned,
        provider: "gemini",
        providerLabel: "Google Gemini Free",
        model,
      };
    } catch {
      // Try next candidate model
    }
  }
  return null;
}

async function callPollinationsKeylessGet(params: {
  systemPrompt: string;
  userPrompt: string;
}): Promise<FreeLlmReply | null> {
  if (process.env.FREE_LLM_ALLOW_KEYLESS === "false") return null;

  const compactContext = params.userPrompt.slice(0, 1150);
  const fullPrompt = [
    "Instruksi Sistem: " + params.systemPrompt.replace(/\s+/g, " ").slice(0, 420),
    compactContext,
  ].join("\n\n");

  const encoded = encodeURIComponent(fullPrompt.slice(0, 1600));
  try {
    const res = await fetchWithTimeout(
      `https://text.pollinations.ai/${encoded}?private=true`,
      { method: "GET" },
      7000
    );
    if (!res.ok) return null;
    const txt = await res.text();
    const cleaned = cleanLlmOutput(txt);
    if (!cleaned) return null;
    return {
      text: cleaned,
      provider: "pollinations",
      providerLabel: "Pollinations Free AI",
      model: "pollinations-anonymous",
    };
  } catch {
    return null;
  }
}

export async function generateViraLlmReply(params: {
  systemPrompt: string;
  userPrompt: string;
  history?: FreeLlmChatTurn[];
  allowAnonymousFallback?: boolean;
}): Promise<FreeLlmReply | null> {
  const explicit = (process.env.FREE_LLM_PROVIDER || "").trim().toLowerCase();
  if (explicit === "none") return null;

  const order: FreeLlmProviderId[] = [
    "ollama",
    "groq",
    "gemini",
    "openrouter",
    "huggingface",
    "custom",
    "pollinations",
  ];
  if (explicit && order.includes(explicit as FreeLlmProviderId)) {
    const p = explicit as FreeLlmProviderId;
    order.splice(order.indexOf(p), 1);
    order.unshift(p);
  }

  for (const provider of order) {
    if (provider === "ollama") {
      const reply = await callOllamaProvider(params);
      if (reply) return reply;
    } else if (provider === "groq") {
      const apiKey = (process.env.GROQ_API_KEY || "").trim();
      if (apiKey) {
        const reply = await callOpenAiCompatibleProvider({
          provider: "groq",
          providerLabel: "Groq Free LLM",
          endpointUrl: "https://api.groq.com/openai/v1/chat/completions",
          apiKey,
          model: (process.env.GROQ_MODEL || "llama-3.1-8b-instant").trim(),
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          history: params.history,
        });
        if (reply) return reply;
      }
    } else if (provider === "gemini") {
      const reply = await callGeminiFreeProvider(params);
      if (reply) return reply;
    } else if (provider === "openrouter") {
      const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
      if (apiKey) {
        const reply = await callOpenAiCompatibleProvider({
          provider: "openrouter",
          providerLabel: "OpenRouter (:free)",
          endpointUrl: "https://openrouter.ai/api/v1/chat/completions",
          apiKey,
          model: (process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free").trim(),
          extraHeaders: {
            "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "https://lms.megavision.net.id",
            "X-Title": "Vira - Virtual Assistant Megaversity",
          },
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          history: params.history,
        });
        if (reply) return reply;
      }
    } else if (provider === "huggingface") {
      const apiKey = (process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || "").trim();
      if (apiKey) {
        const reply = await callOpenAiCompatibleProvider({
          provider: "huggingface",
          providerLabel: "Hugging Face Free",
          endpointUrl: "https://router.huggingface.co/v1/chat/completions",
          apiKey,
          model: (process.env.HF_MODEL || "Qwen/Qwen2.5-7B-Instruct").trim(),
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          history: params.history,
        });
        if (reply) return reply;
      }
    } else if (provider === "custom") {
      const customUrl = (process.env.FREE_LLM_API_URL || "").trim();
      if (customUrl) {
        const reply = await callOpenAiCompatibleProvider({
          provider: "custom",
          providerLabel: "LLM Gratis Kustom",
          endpointUrl: customUrl,
          apiKey: (process.env.FREE_LLM_API_KEY || "").trim() || undefined,
          model: (process.env.FREE_LLM_MODEL || "default").trim(),
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          history: params.history,
        });
        if (reply) return reply;
      }
    } else if (provider === "pollinations") {
      const pollKey = (process.env.POLLINATIONS_API_KEY || "").trim();
      if (pollKey) {
        const reply = await callOpenAiCompatibleProvider({
          provider: "pollinations",
          providerLabel: "Pollinations AI",
          endpointUrl: "https://gen.pollinations.ai/v1/chat/completions",
          apiKey: pollKey,
          model: (process.env.POLLINATIONS_MODEL || "openai").trim(),
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          history: params.history,
        });
        if (reply) return reply;
      } else if (params.allowAnonymousFallback) {
        const reply = await callPollinationsKeylessGet(params);
        if (reply) return reply;
      }
    }
  }

  return null;
}
