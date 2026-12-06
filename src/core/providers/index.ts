import type { FilterSettings } from "../types";
import { OllamaProvider } from "./ollama";
import { OpenAICompatibleProvider } from "./openaiCompatible";
import type { AIProvider } from "./types";

export function createAIProvider(settings: FilterSettings): AIProvider | null {
  if (settings.aiProvider === "openai_compatible") {
    if (!settings.byokApiKey.trim() || !settings.byokBaseUrl.trim() || !settings.byokModel.trim()) {
      return null;
    }
    return new OpenAICompatibleProvider({
      baseUrl: settings.byokBaseUrl,
      apiKey: settings.byokApiKey,
      model: settings.byokModel,
    });
  }

  if (settings.aiProvider === "ollama") {
    if (!settings.ollamaBaseUrl.trim() || !settings.ollamaModel.trim()) {
      return null;
    }
    return new OllamaProvider({
      baseUrl: settings.ollamaBaseUrl,
      model: settings.ollamaModel,
    });
  }

  return null;
}

export * from "./types";
export * from "./openaiCompatible";
export * from "./ollama";
