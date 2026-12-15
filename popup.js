// === НАСТРОЙКИ ЗАЩИТЫ ===
// true — для локальных тестов на вашем ПК
// false — поставить перед финальной упаковкой в ZIP для магазина
const DEV_MODE = false;

// Сюда вписывается 32-символьный ID расширения из кабинета разработчика Chrome / Яндекс
const ALLOWED_IDS = [
  "196c2d23-b60f-4032-bc64-a8abced24688"
];

// Пресеты динамических параметров под рекламные сети РФ
const PRESETS = {
  yandex: {
    source: "yandex",
    medium: "cpc",
    campaign: "{campaign_id}",
    content: "{ad_id}",
    term: "{keyword}"
  },
  vk: {
    source: "vk",
    medium: "cpc",
    campaign: "{{campaign_id}}",
    content: "{{ad_id}}",
    term: "{{geo}}"
  },
  tg: {
    source: "telegram",
    medium: "cpc",
    campaign: "{campaign_id}",
    content: "{ad_id}",
    term: ""
  },
  custom: {
    source: "",
    medium: "",
    campaign: "",
    content: "",
    term: ""
  }
};

// Элементы DOM
const els = {
  baseUrl: document.getElementById("base-url"),
  cleanUrlBtn: document.getElementById("clean-url-btn"),
  presetBtns: document.querySelectorAll(".preset-btn"),
  utmSource: document.getElementById("utm-source"),
  utmMedium: document.getElementById("utm-medium"),
  utmCampaign: document.getElementById("utm-campaign"),
  utmContent: document.getElementById("utm-content"),
  utmTerm: document.getElementById("utm-term"),
  resultUrl: document.getElementById("result-url"),
  copyBtn: document.getElementById("copy-btn"),
  urlStatus: document.getElementById("url-status"),
  historyList: document.getElementById("history-list"),
  historyCount: document.getElementById("history-count")
};

let statusCheckTimeout = null;

// 1. Инициализация при открытии всплывающего окна
document.addEventListener("DOMContentLoaded", async () => {
  // Проверка официального ID расширения (активна при DEV_MODE = false)
  if (!DEV_MODE && chrome.runtime && !ALLOWED_IDS.includes(chrome.runtime.id)) {
    document.body.innerHTML =
      "<div style='padding:20px;font-family:sans-serif;color:#991b1b;background:#fee2e2;'>" +
      "<strong>Ошибка целостности пакета.</strong><br>Скачайте официальную версию UTMka." +
      "</div>";
    return;
  }

  await loadActiveTabUrl();
  applyPreset("yandex");
  await renderHistory();
  bindEvents();
});

// 2. Получение URL текущей открытой вкладки
async function loadActiveTabUrl() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && (tab.url.startsWith("http://") || tab.url.startsWith("https://"))) {
      els.baseUrl.value = tab.url;
      checkUrlAvailability(tab.url);
    } else {
      els.baseUrl.value = "https://example.com";
      setStatusBadge("Системная вкладка", "status-warn");
    }
  } catch (err) {
    console.error("Ошибка чтения вкладки:", err);
    setStatusBadge("Нет доступа к URL", "status-err");
  }
}

// 3. Применение выбранного пресета (Я.Директ, VK, TG, Свой)
function applyPreset(presetKey) {
  const data = PRESETS[presetKey] || PRESETS.custom;

  els.presetBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === presetKey);
  });

  els.utmSource.value = data.source;
  els.utmMedium.value = data.medium;
  els.utmCampaign.value = data.campaign;
  els.utmContent.value = data.content;
  els.utmTerm.value = data.term;

  buildFinalUrl();
}

// 4. Очистка базового URL от существующих utm_* параметров
function cleanExistingUtm(rawUrl) {
  try {
    const urlObj = new URL(rawUrl.trim());
    const keysToDelete = [];
    urlObj.searchParams.forEach((_, key) => {
      if (key.toLowerCase().startsWith("utm_")) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach((k) => urlObj.searchParams.delete(k));
    return urlObj.toString();
  } catch {
    return rawUrl.trim();
  }
}

// 5. Сборка итоговой ссылки с сохранением читаемых фигурных скобок {param}
function buildFinalUrl() {
  const rawBase = els.baseUrl.value.trim();
  if (!rawBase) {
    els.resultUrl.value = "";
    return;
  }

  const cleanBase = cleanExistingUtm(rawBase);

  const params = [
    ["utm_source", els.utmSource.value.trim()],
    ["utm_medium", els.utmMedium.value.trim()],
    ["utm_campaign", els.utmCampaign.value.trim()],
    ["utm_content", els.utmContent.value.trim()],
    ["utm_term", els.utmTerm.value.trim()]
  ].filter(([, val]) => val !== "");

  if (params.length === 0) {
    els.resultUrl.value = cleanBase;
    return;
  }

  const [urlWithoutHash, hashPart] = cleanBase.split("#");
  const separator = urlWithoutHash.includes("?") ? "&" : "?";

  const queryString = params
    .map(([key, val]) => `${encodeURIComponent(key)}=${encodeUtmValue(val)}`)
    .join("&");

  const finalUrl = `${urlWithoutHash}${separator}${queryString}${hashPart ? "#" + hashPart : ""}`;
  els.resultUrl.value = finalUrl;
}

function encodeUtmValue(value) {
  return encodeURIComponent(value)
    .replace(/%7B/gi, "{")
    .replace(/%7D/gi, "}");
}

async function fetchWithTimeout(url, method, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method,
      redirect: "follow",
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

// 6. Проверка HTTP-статуса посадочной страницы (HEAD -> fallback на GET при 405/403)
async function checkUrlAvailability(urlStr) {
  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr.trim());
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      setStatusBadge("Неверный протокол", "status-err");
      return;
    }
  } catch {
    setStatusBadge("Некорректный URL", "status-err");
    return;
  }

  setStatusBadge("Проверка...", "status-loading");
  const targetUrl = parsedUrl.toString();

  try {
    const response = await fetchWithTimeout(targetUrl, "HEAD", 5000);

    if (response.status === 405 || response.status === 403) {
      throw new Error(`HEAD blocked with ${response.status}`);
    }

    handleHttpResponse(response);
  } catch {
    try {
      const responseGet = await fetchWithTimeout(targetUrl, "GET", 6000);
      handleHttpResponse(responseGet);
    } catch {
      setStatusBadge("Сайт недоступен", "status-err");
    }
  }
}

function handleHttpResponse(response) {
  if (response.redirected) {
    setStatusBadge("Редирект (проверьте метки)", "status-warn");
  } else if (response.ok) {
    setStatusBadge(`${response.status} OK`, "status-ok");
  } else {
    setStatusBadge(`Ошибка ${response.status}`, "status-err");
  }
}

function setStatusBadge(text, className) {
  els.urlStatus.textContent = text;
  els.urlStatus.className = `status-badge ${className}`;
}

// 7. Копирование ссылки и сохранение в историю
async function copyAndSave() {
  const urlToCopy = els.resultUrl.value.trim();
  if (!urlToCopy) return;

  try {
    await navigator.clipboard.writeText(urlToCopy);
    const originalText = els.copyBtn.textContent;
    els.copyBtn.textContent = "Скопировано в буфер!";
    els.copyBtn.classList.add("copied");

    setTimeout(() => {
      els.copyBtn.textContent = originalText;
      els.copyBtn.classList.remove("copied");
    }, 1500);

    await saveToHistory(urlToCopy);
  } catch (err) {
    console.error("Ошибка копирования:", err);
  }
}

// 8. Работа с локальной историей в chrome.storage.local
async function saveToHistory(url) {
  const { utmHistory = [] } = await chrome.storage.local.get("utmHistory");
  const updated = [url, ...utmHistory.filter((item) => item !== url)].slice(0, 10);
  await chrome.storage.local.set({ utmHistory: updated });
  await renderHistory();
}

async function renderHistory() {
  const { utmHistory = [] } = await chrome.storage.local.get("utmHistory");
  els.historyCount.textContent = utmHistory.length;
  els.historyList.innerHTML = "";

  if (utmHistory.length === 0) {
    const emptyLi = document.createElement("li");
    emptyLi.textContent = "Пока нет скопированных ссылок";
    emptyLi.style.cursor = "default";
    els.historyList.appendChild(emptyLi);
    return;
  }

  utmHistory.forEach((itemUrl) => {
    const li = document.createElement("li");
    li.textContent = itemUrl;
    li.title = "Нажмите, чтобы скопировать снова:\n" + itemUrl;
    li.addEventListener("click", async () => {
      await navigator.clipboard.writeText(itemUrl);
      li.textContent = "✓ Скопировано: " + itemUrl;
      setTimeout(() => {
        li.textContent = itemUrl;
      }, 1200);
    });
    els.historyList.appendChild(li);
  });
}

// 9. Привязка событий интерфейса
function bindEvents() {
  els.presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
  });

  [els.utmSource, els.utmMedium, els.utmCampaign, els.utmContent, els.utmTerm].forEach((input) => {
    input.addEventListener("input", buildFinalUrl);
  });

  els.baseUrl.addEventListener("input", () => {
    buildFinalUrl();
    clearTimeout(statusCheckTimeout);
    statusCheckTimeout = setTimeout(() => {
      checkUrlAvailability(els.baseUrl.value);
    }, 600);
  });

  els.cleanUrlBtn.addEventListener("click", () => {
    els.baseUrl.value = cleanExistingUtm(els.baseUrl.value);
    buildFinalUrl();
  });

  els.copyBtn.addEventListener("click", copyAndSave);
}