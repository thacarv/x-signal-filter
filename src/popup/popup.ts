import {
  loadOverrides,
  loadSettings,
  loadStats,
  resetStats,
  saveSettings,
  setHandleOverride,
} from "../core/storage";
import type { AIProviderKind, DisplayMode, FilterSettings } from "../core/types";

const BYOK_PRESETS: Record<string, { baseUrl: string; model: string }> = {
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.1-8b-instant",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash-lite",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.1-8b-instruct",
  },
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

const enabledInput = el<HTMLInputElement>("enabled");
const thresholdInput = el<HTMLInputElement>("slopThreshold");
const thresholdValue = el<HTMLElement>("thresholdValue");
const protectFollowedInput = el<HTMLInputElement>("protectFollowed");
const filterAutomatedInput = el<HTMLInputElement>("filterAutomatedAccounts");
const filterParodyInput = el<HTMLInputElement>("filterParodyAccounts");
const showDebugBadgesInput = el<HTMLInputElement>("showDebugBadges");
const aiProviderSelect = el<HTMLSelectElement>("aiProvider");
const byokFields = el<HTMLElement>("byokFields");
const ollamaFields = el<HTMLElement>("ollamaFields");
const byokBaseUrlInput = el<HTMLInputElement>("byokBaseUrl");
const byokModelInput = el<HTMLInputElement>("byokModel");
const byokApiKeyInput = el<HTMLInputElement>("byokApiKey");
const ollamaBaseUrlInput = el<HTMLInputElement>("ollamaBaseUrl");
const ollamaModelInput = el<HTMLInputElement>("ollamaModel");
const statusMsg = el<HTMLElement>("statusMsg");

async function hydrate(): Promise<void> {
  const [settings, stats, overrides] = await Promise.all([
    loadSettings(),
    loadStats(),
    loadOverrides(),
  ]);

  enabledInput.checked = settings.enabled;
  thresholdInput.value = String(settings.slopThreshold);
  thresholdValue.textContent = `${settings.slopThreshold} / 100`;
  protectFollowedInput.checked = settings.protectFollowed;
  filterAutomatedInput.checked = settings.filterAutomatedAccounts;
  filterParodyInput.checked = settings.filterParodyAccounts;
  showDebugBadgesInput.checked = settings.showDebugBadges;

  const radio = document.querySelector<HTMLInputElement>(
    `input[name="displayMode"][value="${settings.displayMode}"]`
  );
  if (radio) radio.checked = true;

  aiProviderSelect.value = settings.aiProvider;
  byokBaseUrlInput.value = settings.byokBaseUrl;
  byokModelInput.value = settings.byokModel;
  byokApiKeyInput.value = settings.byokApiKey;
  ollamaBaseUrlInput.value = settings.ollamaBaseUrl;
  ollamaModelInput.value = settings.ollamaModel;
  toggleProviderFields(settings.aiProvider);

  el("statScanned").textContent = String(stats.totalScanned);
  el("statHeuristic").textContent = String(stats.heuristicFiltered);
  el("statAiFiltered").textContent = String(stats.aiFiltered);
  el("statAiCleared").textContent = String(stats.aiCleared);

  renderOverrides(overrides);
}

function toggleProviderFields(kind: AIProviderKind): void {
  byokFields.classList.toggle("hidden", kind !== "openai_compatible");
  ollamaFields.classList.toggle("hidden", kind !== "ollama");
}

function renderOverrides(overrides: Record<string, "human" | "farm">): void {
  const entries = Object.entries(overrides);
  el("overrideCount").textContent = String(entries.length);
  const container = el("overrideList");
  container.innerHTML = "";

  if (!entries.length) {
    const empty = document.createElement("span");
    empty.className = "hint";
    empty.textContent = "Nenhuma conta marcada manualmente ainda.";
    container.append(empty);
    return;
  }

  for (const [handle, verdict] of entries) {
    const chip = document.createElement("span");
    chip.className = `override-chip ${verdict}`;
    chip.textContent = `@${handle} (${verdict === "human" ? "humano" : "farm"}) `;

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.title = "Remover";
    del.addEventListener("click", async () => {
      const updated = await setHandleOverride(handle, null);
      renderOverrides(updated);
    });

    chip.append(del);
    container.append(chip);
  }
}

function readFormSettings(): Partial<FilterSettings> {
  const modeRadio = document.querySelector<HTMLInputElement>('input[name="displayMode"]:checked');
  const displayMode: DisplayMode = modeRadio?.value === "hide" ? "hide" : "collapse";
  const slopThreshold = Number(thresholdInput.value) || 65;

  return {
    enabled: enabledInput.checked,
    displayMode,
    slopThreshold,
    grayZoneMin: Math.max(20, slopThreshold - 30),
    protectFollowed: protectFollowedInput.checked,
    filterAutomatedAccounts: filterAutomatedInput.checked,
    filterParodyAccounts: filterParodyInput.checked,
    showDebugBadges: showDebugBadgesInput.checked,
    aiProvider: aiProviderSelect.value as AIProviderKind,
    byokBaseUrl: byokBaseUrlInput.value.trim(),
    byokModel: byokModelInput.value.trim(),
    byokApiKey: byokApiKeyInput.value.trim(),
    ollamaBaseUrl: ollamaBaseUrlInput.value.trim(),
    ollamaModel: ollamaModelInput.value.trim(),
  };
}

async function ensureHostPermissionIfNeeded(settings: Partial<FilterSettings>): Promise<boolean> {
  const rawUrl =
    settings.aiProvider === "openai_compatible"
      ? settings.byokBaseUrl
      : settings.aiProvider === "ollama"
        ? settings.ollamaBaseUrl
        : "";
  if (!rawUrl) return true;

  try {
    const parsed = new URL(rawUrl);
    const originPattern = `${parsed.protocol}//${parsed.hostname}/*`;
    const alreadyGranted = await chrome.permissions.contains({ origins: [originPattern] });
    if (alreadyGranted) return true;
    return await chrome.permissions.request({ origins: [originPattern] });
  } catch {
    return true;
  }
}

function setStatus(text: string, isError = false): void {
  statusMsg.textContent = text;
  statusMsg.classList.toggle("error", isError);
}

// Instant reactive toggles for top controls
enabledInput.addEventListener("change", () => {
  void saveSettings({ enabled: enabledInput.checked });
});

protectFollowedInput.addEventListener("change", () => {
  void saveSettings({ protectFollowed: protectFollowedInput.checked });
});

filterAutomatedInput.addEventListener("change", () => {
  void saveSettings({ filterAutomatedAccounts: filterAutomatedInput.checked });
});

filterParodyInput.addEventListener("change", () => {
  void saveSettings({ filterParodyAccounts: filterParodyInput.checked });
});

showDebugBadgesInput.addEventListener("change", () => {
  void saveSettings({ showDebugBadges: showDebugBadgesInput.checked });
});

document.querySelectorAll<HTMLInputElement>('input[name="displayMode"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    const displayMode: DisplayMode = radio.value === "hide" ? "hide" : "collapse";
    void saveSettings({ displayMode });
  });
});

thresholdInput.addEventListener("input", () => {
  thresholdValue.textContent = `${thresholdInput.value} / 100`;
});

aiProviderSelect.addEventListener("change", () => {
  toggleProviderFields(aiProviderSelect.value as AIProviderKind);
});

document.querySelectorAll<HTMLButtonElement>(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = BYOK_PRESETS[btn.dataset.preset ?? ""];
    if (!preset) return;
    byokBaseUrlInput.value = preset.baseUrl;
    byokModelInput.value = preset.model;
    setStatus(`Preset '${btn.textContent}' preenchido — cole sua API key e clique em Salvar.`);
  });
});

el("saveBtn").addEventListener("click", async () => {
  const next = readFormSettings();
  const granted = await ensureHostPermissionIfNeeded(next);
  if (!granted) {
    setStatus("Permissão de rede negada para esse host customizado.", true);
    return;
  }
  await saveSettings(next);
  setStatus("Configurações salvas! Feed atualizado em tempo real.");
});

el("testAiBtn").addEventListener("click", async () => {
  const next = readFormSettings();
  const granted = await ensureHostPermissionIfNeeded(next);
  if (!granted) {
    setStatus("Permissão de rede negada para testar esse endpoint.", true);
    return;
  }
  await saveSettings(next);
  setStatus("Testando conexão com o provedor de IA...");

  chrome.runtime.sendMessage(
    { type: "TEST_AI_PROVIDER" },
    (resp?: { ok?: boolean; info?: string; error?: string }) => {
      if (chrome.runtime.lastError) {
        setStatus(`Erro: ${chrome.runtime.lastError.message}`, true);
        return;
      }
      if (!resp?.ok) {
        setStatus(`Falha: ${resp?.error ?? "erro desconhecido"}`, true);
        return;
      }
      setStatus(resp.info ?? "Conexão OK!");
    }
  );
});

el("resetStatsBtn").addEventListener("click", async () => {
  await resetStats();
  await hydrate();
});

el("clearOverridesBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ xsf_handle_overrides: {} });
  renderOverrides({});
});

void hydrate();
