/**
 * Minimal Anthropic Messages API client over fetch (no SDK).
 *
 * Used by the risk stage. Kept dependency-free on purpose so the whole tool
 * runs in GitHub Actions with `node bin/testing-buddy.mjs` — no install step.
 * Structured JSON is requested via `output_config.format` (a json_schema), which
 * Sonnet 4.6 and Haiku 4.5 both support.
 */

export const MODELS = {
  sonnet: "claude-sonnet-4-6",
  haiku: "claude-haiku-4-5",
  opus: "claude-opus-4-8",
};

export const DEFAULT_MODEL = MODELS.sonnet;

/** Accept a friendly alias (sonnet/haiku/opus) or a full model id. */
export function resolveModel(name) {
  if (!name) return DEFAULT_MODEL;
  return MODELS[name] || name;
}

export async function callClaude({
  apiKey,
  model,
  system,
  user,
  schema,
  maxTokens = 2048,
  timeoutMs = 60000,
}) {
  const body = {
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  };
  if (schema) {
    body.output_config = { format: { type: "json_schema", schema } };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Anthropic API ${res.status}: ${detail.slice(0, 300)}`);
  }

  const data = await res.json();
  if (data.stop_reason === "refusal") {
    throw new Error("request was declined by safety classifiers");
  }
  return (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
}
