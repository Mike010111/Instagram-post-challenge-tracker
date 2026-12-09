const API_BASE_URL = window.APP_CONFIG.apiBaseUrl;

// Бесплатный инстанс Render засыпает, и первый ответ может идти до минуты
const WAKE_UP_HINT_DELAY_MS = 5000;
const NETWORK_RETRY_DELAY_MS = 3000;

const nodes = {
  followers: document.getElementById("followers"),
  followersGrowth: document.getElementById("followers-growth"),
  posts: document.getElementById("posts"),
  remaining: document.getElementById("remaining"),
  daysRemaining: document.getElementById("days-remaining"),
  avgCurrent: document.getElementById("avg-current"),
  avgRequired: document.getElementById("avg-required"),
  postedThisYear: document.getElementById("posted-this-year"),
  progressPercent: document.getElementById("progress-percent"),
  motivation: document.getElementById("motivation"),
  updatedAt: document.getElementById("updated-at"),
  refreshButton: document.getElementById("refresh-button"),
  ring: document.getElementById("ring-progress"),
};

let lastFetchTimestamp = 0;
let isModalLocked = false;
let currentModalState = null;

const ringRadius = Number(nodes.ring.getAttribute("r")) || 88;
const ringLength = 2 * Math.PI * ringRadius;
nodes.ring.style.strokeDasharray = `${ringLength}`;
nodes.ring.style.strokeDashoffset = `${ringLength}`;

// --- Вспомогательные функции ---
function formatInt(value) {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function formatSignedInt(value) {
  if (value > 0) return `+${formatInt(value)}`;
  return formatInt(value);
}

function formatAvg(value) {
  return Number(value).toLocaleString("ru-RU", {
    minimumFractionDigits: value >= 1 ? 1 : 2,
    maximumFractionDigits: value >= 1 ? 2 : 3,
  });
}

function formatPercent(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  return Number.isInteger(rounded)
    ? `${rounded}%`
    : `${rounded.toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%`;
}

function applyRing(progressPercent) {
  const clamped = Math.max(0, Math.min(100, Number(progressPercent) || 0));
  const offset = ringLength * (1 - clamped / 100);
  nodes.ring.style.strokeDashoffset = String(offset);
  if (nodes.progressPercent) {
    nodes.progressPercent.textContent = formatPercent(clamped);
  }
}

function setError(message) {
  nodes.motivation.textContent = message;
  nodes.motivation.classList.add("error");
}

function updateUI(data) {
  nodes.followers.textContent = formatInt(data.currentFollowers);
  nodes.followersGrowth.textContent = formatSignedInt(data.followersGrowth);
  nodes.followersGrowth.classList.toggle("is-positive", data.followersGrowth > 0);
  nodes.posts.textContent = formatInt(data.currentPosts);
  nodes.remaining.textContent = formatInt(data.remainingPosts);
  nodes.daysRemaining.textContent = formatInt(data.daysRemainingInclusive);
  nodes.avgCurrent.textContent = `${formatAvg(data.currentAvgPostsPerDay)} / день`;
  nodes.avgRequired.textContent = `${formatAvg(data.requiredAvgPostsPerDay)} / день`;
  nodes.postedThisYear.textContent = formatInt(data.postedThisYear);
  nodes.motivation.textContent = data.motivation;
  nodes.updatedAt.textContent = `Обновлено: ${new Date(data.lastUpdatedAt).toLocaleString("ru-RU", { timeZone: "Europe/Belgrade" })}`;

  lastFetchTimestamp = new Date(data.lastUpdatedAt).getTime();
  applyRing(data.progressPercent);
}

async function fetchStats(url) {
  const response = await fetch(url);
  const data = await response.json();
  if (!response.ok) {
    const message = [data.error, data.details].filter(Boolean).join(": ");
    throw { status: response.status, message: message || "Ошибка сервера" };
  }
  return data;
}

async function fetchStatsWithRetry(url) {
  try {
    return await fetchStats(url);
  } catch (error) {
    // Повторяем только сетевой сбой: fetch бросает TypeError, а HTTP-ошибки приходят объектом со статусом
    if (!(error instanceof TypeError)) throw error;
    await new Promise((resolve) => setTimeout(resolve, NETWORK_RETRY_DELAY_MS));
    return fetchStats(url);
  }
}

async function loadData() {
  nodes.motivation.classList.remove("error");
  nodes.motivation.textContent = "Обновляю данные...";
  const wakeUpHintTimer = setTimeout(() => {
    nodes.motivation.textContent = "Сервер просыпается, это может занять до минуты...";
  }, WAKE_UP_HINT_DELAY_MS);
  try {
    const data = await fetchStatsWithRetry(`${API_BASE_URL}/api/instagram-stats`);
    updateUI(data);
  } catch (error) {
    setError(`Не получилось обновить данные: ${error.message}`);
  } finally {
    clearTimeout(wakeUpHintTimer);
  }
}

// --- Модальное окно ---
const modalNodes = {
  overlay: document.getElementById("admin-modal"),
  closeBtn: document.getElementById("modal-close"),
  imgInitial: document.getElementById("modal-img-initial"),
  imgError: document.getElementById("modal-img-error"),
  imgLoading: document.getElementById("modal-img-loading"),
  title: document.getElementById("modal-title"),
  desc: document.getElementById("modal-desc"),
  input: document.getElementById("admin-input"),
  content: document.querySelector(".modal-content"),
};

function showModalImage(state) {
  modalNodes.imgInitial.classList.toggle("hidden", state !== "initial");
  modalNodes.imgError.classList.toggle("hidden", state !== "error");
  modalNodes.imgLoading.classList.toggle("hidden", state !== "loading");
}

function setSpinner(show) {
  modalNodes.content.classList.toggle("locked", show);
}

function setCloseButtonDisabled(disabled) {
  modalNodes.closeBtn.classList.toggle("disabled", disabled);
}

function setModalLock(lock) {
  isModalLocked = lock;
  setCloseButtonDisabled(lock);
  modalNodes.input.disabled = lock;
}

function setModalState(state, errorMessage = "") {
  // Повторная ошибка – только анимация
  if (currentModalState === "error" && state === "error") {
    modalNodes.title.textContent = errorMessage || "Доступ запрещен. Попробуйте еще раз:";
    modalNodes.input.value = "";
    modalNodes.input.classList.remove("error-shake");
    void modalNodes.input.offsetWidth;
    modalNodes.input.classList.add("error-shake");
    modalNodes.input.focus();
    setModalLock(false);
    setSpinner(false);
    return;
  }

  currentModalState = state;
  setSpinner(false);

  const closeLocked = state === "loading";
  setModalLock(closeLocked);

  if (state === "initial") {
    showModalImage("initial");
    modalNodes.title.textContent = "А вы кто?";
    modalNodes.desc.classList.add("hidden");
    modalNodes.input.classList.remove("hidden", "error-shake");
    modalNodes.input.value = "";
    setTimeout(() => modalNodes.input.focus(), 50);
  } else if (state === "error") {
    showModalImage("error");
    modalNodes.title.textContent = errorMessage || "Доступ запрещен. Попробуйте еще раз:";
    modalNodes.desc.classList.add("hidden");
    modalNodes.input.classList.remove("hidden");
    modalNodes.input.value = "";
    modalNodes.input.classList.remove("error-shake");
    void modalNodes.input.offsetWidth;
    modalNodes.input.classList.add("error-shake");
    modalNodes.input.focus();
  } else if (state === "loading") {
    showModalImage("loading");
    modalNodes.title.textContent = "Пушка! Погнали делать контент :)";
    modalNodes.desc.classList.remove("hidden");
    modalNodes.input.classList.add("hidden");
  }
}

function openModal() {
  setModalState("initial");
  modalNodes.overlay.classList.remove("hidden");
}

function closeModal() {
  if (isModalLocked) return;
  modalNodes.overlay.classList.add("hidden");
  setModalLock(false);
  setSpinner(false);
}

modalNodes.closeBtn.addEventListener("click", closeModal);
modalNodes.overlay.addEventListener("click", (e) => {
  if (e.target === modalNodes.overlay) closeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modalNodes.overlay.classList.contains("hidden")) {
    closeModal();
  }
});

// Основной обработчик Enter
modalNodes.input.addEventListener("keydown", async (e) => {
  if (e.key !== "Enter") return;

  const secret = modalNodes.input.value.trim();
  if (!secret) return;

  // --- Фаза 1: проверка секрета (со спиннером) ---
  setSpinner(true);
  setModalLock(true);
  modalNodes.input.disabled = true;

  try {
    const checkRes = await fetch(`${API_BASE_URL}/api/check-secret?secret=${encodeURIComponent(secret)}`);
    if (!checkRes.ok) {
      throw { status: checkRes.status, message: "Доступ запрещен. Вы не админ!" };
    }

    setModalState("loading");

    // --- Фаза 2: запуск обновления данных (без спиннера) ---
    const dataUrl = `${API_BASE_URL}/api/instagram-stats?force=true&secret=${encodeURIComponent(secret)}`;
    const data = await fetchStats(dataUrl);
    updateUI(data);

    setModalLock(false);
    closeModal();
  } catch (error) {
    setSpinner(false);
    const errorMsg = error.message || "Ошибка обновления";
    setModalState("error", errorMsg);
  }
});

// Сброс красной обводки при вводе
modalNodes.input.addEventListener("input", () => {
  modalNodes.input.classList.remove("error-shake");
});

nodes.refreshButton.addEventListener("click", openModal);

// Первичная загрузка
loadData();
