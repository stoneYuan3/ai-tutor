export type ProviderId = "chatgpt" | "anthropic" | "openai" | "google" | "deepseek" | "openrouter" | "ollama" | "custom";
export type Provider = { id: ProviderId; label: string; note: string; baseUrl: string; key: "required" | "optional" | "none"; keyUrl?: string };

export const PROVIDERS: Provider[] = [
  { id: "chatgpt", label: "ChatGPT plan", note: "Uses your ChatGPT subscription instead of an API key. It shares the usage limits of your plan.", baseUrl: "https://api.openai.com/v1", key: "none" },
  { id: "openrouter", label: "OpenRouter", note: "One key for models from many companies.", baseUrl: "https://openrouter.ai/api/v1", key: "required", keyUrl: "https://openrouter.ai/keys" },
  { id: "anthropic", label: "Anthropic", note: "Claude models.", baseUrl: "https://api.anthropic.com/v1", key: "required", keyUrl: "https://platform.claude.com/settings/keys" },
  { id: "openai", label: "OpenAI API", note: "GPT models, billed by use.", baseUrl: "https://api.openai.com/v1", key: "required", keyUrl: "https://platform.openai.com/api-keys" },
  { id: "google", label: "Google", note: "Gemini models.", baseUrl: "https://generativelanguage.googleapis.com/v1beta", key: "required", keyUrl: "https://aistudio.google.com/apikey" },
  { id: "deepseek", label: "DeepSeek", note: "DeepSeek models.", baseUrl: "https://api.deepseek.com", key: "required", keyUrl: "https://platform.deepseek.com/api_keys" },
  { id: "ollama", label: "Ollama", note: "Free models running on your own computer.", baseUrl: "http://localhost:11434/v1", key: "none" },
  { id: "custom", label: "Other", note: "Any service with an OpenAI-compatible API, such as Groq, Mistral or LM Studio.", baseUrl: "", key: "optional" },
];
/** Providers whose address people type in themselves. */
export const ownAddress = (id: string) => id === "custom" || id === "ollama";
export const provider = (id: string) => PROVIDERS.find((p) => p.id === id);
