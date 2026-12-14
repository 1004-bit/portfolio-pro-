const TYPE_META = {
  수업: { color: "#cfe0f5", label: "수업" },
  과제: { color: "#dcd5f5", label: "과제" },
  시험: { color: "#f3c8d2", label: "시험" },
  공부: { color: "#cfe9d6", label: "공부" },
  개인: { color: "#f8e7a6", label: "개인" },
};

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
const SCHEDULE_API_URL = "https://script.google.com/macros/s/AKfycbx9xsjYh3dnLCrZN6Ta8nlB8AHDpiQQ32DNfENSXC9QHR6mUkMZGi2zCLsIwMlMaueL/exec";
const API_KEY_STORAGE_NAME = "plan-d-schedule-api-key";
const today = startOfDay(new Date());
let schedules = [];
let activeFilter = "all";
let toastTimer;
let memoryApiKey = "";

const elements = {
  todayLabel: document.querySelector("#today-label"),
  welcomeMessage: document.querySelector("#welcome-message"),
  weekStrip: document.querySelector("#week-strip"),
  todayList: document.querySelector("#today-list"),
  todayCount: document.querySelector("#today-count"),
  weekList: document.querySelector("#week-list"),
  examList: document.querySelector("#exam-list"),
  nearestExamDday: document.querySelector("#nearest-exam-dday"),
  completedCount: document.querySelector("#completed-count"),
  remainingCount: document.querySelector("#remaining-count"),
  focusTime: document.querySelector("#focus-time"),
  progressRing: document.querySelector("#progress-ring"),
  progressNumber: document.querySelector("#progress-number"),
  progressCaption: document.querySelector("#progress-caption"),
  dialog: document.querySelector("#schedule-dialog"),
  form: document.querySelector("#schedule-form"),
  dialogTitle: document.querySelector("#dialog-title"),
  deleteButton: document.querySelector("#delete-button"),
  connectionButton: document.querySelector("#connection-button"),
  connectionLabel: document.querySelector("#connection-label"),
  connectionDialog: document.querySelector("#connection-dialog"),
  connectionForm: document.querySelector("#connection-form"),
  connectionHelp: document.querySelector("#connection-help"),
  apiKeyInput: document.querySelector("#schedule-api-key"),
  connectButton: document.querySelector("#connect-button"),
  disconnectButton: document.querySelector("#disconnect-button"),
  toast: document.querySelector("#toast"),
};

initialize().catch(handleUnexpectedError);

async function initialize() {
  renderDateHeader();
  renderWeekStrip();
  renderDashboard();
  setDefaultFormDates();
  bindEvents();
  updateConnectionState(getApiKey() ? "loading" : "disconnected");

  if (getApiKey()) {
    await loadSchedules();
  } else {
    window.setTimeout(openConnectionDialog, 350);
  }
}

function bindEvents() {
  document.querySelectorAll("[data-open-form]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!getApiKey()) {
        openConnectionDialog();
        return;
      }
      openScheduleForm();
    });
  });

  document.querySelectorAll("[data-close-form]").forEach((button) => {
    button.addEventListener("click", closeScheduleForm);
  });

  document.querySelectorAll("[data-open-connection]").forEach((button) => {
    button.addEventListener("click", openConnectionDialog);
  });

  document.querySelectorAll("[data-close-connection]").forEach((button) => {
    button.addEventListener("click", closeConnectionDialog);
  });

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((item) => {
        item.classList.toggle("is-active", item === button);
      });
      renderWeekTasks();
    });
  });

  elements.form.addEventListener("submit", handleFormSubmit);
  elements.deleteButton.addEventListener("click", deleteCurrentSchedule);
  elements.connectionForm.addEventListener("submit", handleConnectionSubmit);
  elements.disconnectButton.addEventListener("click", disconnectScheduleApi);

  elements.weekList.addEventListener("click", (event) => {
    const completeButton = event.target.closest("[data-complete-id]");
    const editButton = event.target.closest("[data-edit-id]");

    if (completeButton) {
      toggleScheduleComplete(completeButton.dataset.completeId);
    } else if (editButton) {
      openScheduleForm(editButton.dataset.editId);
    }
  });

  elements.todayList.addEventListener("click", (event) => {
    const editButton = event.target.closest("[data-edit-id]");
    if (editButton) openScheduleForm(editButton.dataset.editId);
  });

  elements.dialog.addEventListener("click", (event) => {
    if (event.target === elements.dialog) closeScheduleForm();
  });

  elements.connectionDialog.addEventListener("click", (event) => {
    if (event.target === elements.connectionDialog) closeConnectionDialog();
  });
}

function renderDateHeader() {
  elements.todayLabel.textContent = new Intl.DateTimeFormat("ko-KR", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(today);

  const hour = new Date().getHours();
  if (hour < 12) {
    elements.welcomeMessage.textContent = "좋은 아침이에요. 오늘 꼭 필요한 일부터 가볍게 시작해 보세요.";
  } else if (hour < 18) {
    elements.welcomeMessage.textContent = "지금까지도 잘하고 있어요. 남은 일정은 중요한 순서대로 정리해 봐요.";
  } else {
    elements.welcomeMessage.textContent = "오늘 한 일을 확인하고, 내일의 부담을 조금 덜어 둘 시간이에요.";
  }
}

function renderWeekStrip() {
  const weekStart = getWeekStart(today);
  elements.weekStrip.innerHTML = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index);
    const isToday = sameDay(date, today);
    return `
      <div class="week-day${isToday ? " is-today" : ""}"${isToday ? ' aria-current="date"' : ""}>
        <span>${DAY_NAMES[date.getDay()]}</span>
        <strong>${date.getDate()}</strong>
      </div>
    `;
  }).join("");
}

function renderDashboard() {
  renderTodaySchedules();
  renderWeekTasks();
  renderExams();
  renderSummary();
}

async function loadSchedules() {
  updateConnectionState("loading");
  try {
    const data = await sendPrivateRequest("list", {
      filters: { limit: 100 },
    });
    schedules = Array.isArray(data.schedules) ? data.schedules : [];
    renderDashboard();
    updateConnectionState("connected");
    return true;
  } catch (error) {
    schedules = [];
    renderDashboard();
    updateConnectionState("disconnected");

    if (error.code === "UNAUTHORIZED") {
      clearApiKey();
      openConnectionDialog();
      setConnectionError("관리용 키가 올바르지 않습니다. Script Properties 값을 다시 확인해 주세요.");
    } else {
      setConnectionError(error.message || "구글 시트에서 일정을 불러오지 못했습니다.");
      showToast(error.message || "일정을 불러오지 못했습니다.");
    }
    return false;
  }
}

function renderTodaySchedules() {
  const todaySchedules = schedules
    .filter((schedule) => sameDay(new Date(schedule.start), today))
    .sort((a, b) => new Date(a.start) - new Date(b.start));

  elements.todayCount.textContent = `${todaySchedules.length}개`;
  elements.todayList.innerHTML = todaySchedules.length
    ? todaySchedules.map((schedule) => {
        const meta = getTypeMeta(schedule.type);
        return `
          <div class="timeline-item">
            <time class="timeline-time" datetime="${escapeHtml(schedule.start)}">${formatTime(schedule.start)}</time>
            <div class="timeline-content" style="--item-color: ${meta.color}">
              <div class="schedule-copy">
                <strong>${escapeHtml(schedule.title)}</strong>
                <span>${escapeHtml(schedule.subject || schedule.type)} · ${escapeHtml(schedule.priority)}</span>
              </div>
              <span class="schedule-source">${escapeHtml(schedule.source)}</span>
              <button class="schedule-edit" type="button" data-edit-id="${escapeHtml(schedule.id)}" aria-label="${escapeHtml(schedule.title)} 일정 수정"></button>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="empty-state">오늘 등록된 일정이 없어요.<br />새 일정을 가볍게 추가해 보세요.</div>';
}

function renderWeekTasks() {
  const weekStart = getWeekStart(today);
  const weekEnd = addDays(weekStart, 7);
  const weeklyTasks = schedules
    .filter((schedule) => {
      const due = new Date(schedule.due);
      const matchesWeek = due >= weekStart && due < weekEnd;
      const matchesFilter = activeFilter === "all" || schedule.type === activeFilter;
      return matchesWeek && matchesFilter;
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "완료" ? 1 : -1;
      return new Date(a.due) - new Date(b.due);
    });

  elements.weekList.innerHTML = weeklyTasks.length
    ? weeklyTasks.map((schedule) => {
        const meta = getTypeMeta(schedule.type);
        const complete = schedule.status === "완료";
        return `
          <div class="task-item${complete ? " is-complete" : ""}" style="--item-color: ${meta.color}">
            <button
              class="task-check"
              type="button"
              data-complete-id="${escapeHtml(schedule.id)}"
              aria-label="${escapeHtml(schedule.title)} ${complete ? "완료 취소" : "완료 처리"}"
              aria-pressed="${complete}"
            >✓</button>
            <div>
              <span class="task-title">${escapeHtml(schedule.title)}</span>
              <div class="task-meta">
                <span>${escapeHtml(schedule.type)}</span>
                <span>${escapeHtml(schedule.subject || "과목 없음")}</span>
                <span>${escapeHtml(schedule.source)} 등록</span>
                ${schedule.isPublic ? "<span>포트폴리오 공개</span>" : ""}
                ${schedule.type === "시험" ? `<span class="task-dday">${formatDday(schedule.due)}</span>` : ""}
              </div>
            </div>
            <button class="task-date" type="button" data-edit-id="${escapeHtml(schedule.id)}" aria-label="${escapeHtml(schedule.title)} 일정 수정">
              ${formatWeekDate(schedule.due)}
            </button>
          </div>
        `;
      }).join("")
    : '<div class="empty-state">이 조건에 맞는 이번 주 할 일이 없어요.</div>';
}

function renderExams() {
  const upcomingExams = schedules
    .filter((schedule) => schedule.type === "시험" && new Date(schedule.due) >= today)
    .sort((a, b) => new Date(a.due) - new Date(b.due))
    .slice(0, 3);

  const hasUpcomingExam = upcomingExams.length > 0;
  elements.nearestExamDday.textContent = hasUpcomingExam
    ? formatDday(upcomingExams[0].due)
    : "시험 없음";
  elements.nearestExamDday.classList.toggle("is-empty", !hasUpcomingExam);
  elements.nearestExamDday.setAttribute(
    "aria-label",
    hasUpcomingExam
      ? `가장 가까운 시험 ${upcomingExams[0].title}, ${formatDday(upcomingExams[0].due)}`
      : "다가오는 시험 없음",
  );

  elements.examList.innerHTML = upcomingExams.length
    ? upcomingExams.map((exam, index) => {
        const colors = ["#f3c8d2", "#dcd5f5", "#cfe0f5"];
        return `
          <div class="exam-item" style="--item-color: ${colors[index % colors.length]}">
            <span class="exam-dday">${formatDday(exam.due)}</span>
            <div class="exam-copy">
              <strong>${escapeHtml(exam.title)}</strong>
              <span>${escapeHtml(exam.subject || "시험")} · ${formatFullDate(exam.due)}</span>
            </div>
          </div>
        `;
      }).join("")
    : '<div class="empty-state">다가오는 시험이 없어요.</div>';
}

function renderSummary() {
  const weekStart = getWeekStart(today);
  const weekEnd = addDays(weekStart, 7);
  const weeklySchedules = schedules.filter((schedule) => {
    const due = new Date(schedule.due);
    return due >= weekStart && due < weekEnd;
  });
  const completed = weeklySchedules.filter((schedule) => schedule.status === "완료").length;
  const remaining = weeklySchedules.length - completed;
  const progress = weeklySchedules.length ? Math.round((completed / weeklySchedules.length) * 100) : 0;
  const focusHours = schedules
    .filter((schedule) => sameDay(new Date(schedule.start), today) && ["공부", "과제"].includes(schedule.type))
    .reduce((total, schedule) => {
      const duration = Math.max(0, new Date(schedule.due) - new Date(schedule.start));
      return total + duration / 3_600_000;
    }, 0);

  elements.completedCount.textContent = `${completed}개`;
  elements.remainingCount.textContent = `${remaining}개`;
  elements.focusTime.textContent = `${formatHours(focusHours)}시간`;
  elements.progressNumber.textContent = `${progress}%`;
  elements.progressRing.style.setProperty("--progress", `${progress}%`);
  elements.progressRing.setAttribute("aria-label", `이번 주 완료율 ${progress}퍼센트`);
  elements.progressCaption.textContent = progress >= 80
    ? "목표에 거의 도착했어요!"
    : progress >= 40
      ? "좋은 흐름이에요. 조금만 더!"
      : "중요한 일 하나부터 시작해 봐요.";
}

function openScheduleForm(id = "") {
  elements.form.reset();
  elements.form.elements.id.value = "";
  elements.dialogTitle.textContent = "새 일정 등록";
  elements.deleteButton.classList.add("is-hidden");
  setDefaultFormDates();

  if (id) {
    const schedule = schedules.find((item) => item.id === id);
    if (!schedule) return;

    elements.dialogTitle.textContent = "일정 수정";
    elements.deleteButton.classList.remove("is-hidden");
    elements.form.elements.id.value = schedule.id;
    elements.form.elements.title.value = schedule.title;
    elements.form.elements.type.value = schedule.type;
    elements.form.elements.subject.value = schedule.subject;
    elements.form.elements.start.value = toLocalInputValue(schedule.start);
    elements.form.elements.due.value = toLocalInputValue(schedule.due);
    elements.form.elements.priority.value = schedule.priority;
    elements.form.elements.status.value = schedule.status;
    elements.form.elements.memo.value = schedule.memo;
    elements.form.elements.isPublic.checked = schedule.isPublic;
  }

  elements.dialog.showModal();
  requestAnimationFrame(() => elements.form.elements.title.focus());
}

function closeScheduleForm() {
  elements.dialog.close();
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (!elements.form.reportValidity()) return;

  const formData = new FormData(elements.form);
  const id = String(formData.get("id") || "");
  const defaultStart = new Date();
  defaultStart.setMinutes(Math.ceil(defaultStart.getMinutes() / 30) * 30, 0, 0);
  const startInput = String(formData.get("start") || "");
  const dueInput = String(formData.get("due") || "");
  const startDate = startInput ? new Date(startInput) : defaultStart;
  const dueDate = dueInput ? new Date(dueInput) : new Date(startDate.getTime() + 60 * 60 * 1000);

  if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(dueDate.getTime())) {
    showToast("시작과 마감 날짜를 확인해 주세요.");
    return;
  }

  const schedule = {
    title: String(formData.get("title")).trim(),
    type: String(formData.get("type") || "개인"),
    subject: String(formData.get("subject")).trim(),
    start: startDate.toISOString(),
    due: dueDate.toISOString(),
    priority: String(formData.get("priority") || "보통"),
    status: String(formData.get("status") || "예정"),
    memo: String(formData.get("memo")).trim(),
    source: "앱",
    isPublic: formData.get("isPublic") === "on",
  };

  if (dueDate < startDate) {
    showToast("마감 시각은 시작 시각보다 늦어야 해요.");
    return;
  }

  if (id) schedule.id = id;

  setScheduleFormBusy(true);
  try {
    await sendPrivateRequest(id ? "update" : "create", { data: schedule });
    closeScheduleForm();
    await loadSchedules();
    showToast(id ? "일정을 수정하고 구글 시트에 저장했어요." : "일정을 구글 시트에 저장했어요.");
  } catch (error) {
    showToast(error.message || "일정을 저장하지 못했습니다.");
    if (error.code === "UNAUTHORIZED") {
      clearApiKey();
      closeScheduleForm();
      openConnectionDialog();
    }
  } finally {
    setScheduleFormBusy(false);
  }
}

async function toggleScheduleComplete(id) {
  const schedule = schedules.find((item) => item.id === id);
  if (!schedule) return;
  const nextStatus = schedule.status === "완료" ? "예정" : "완료";

  try {
    await sendPrivateRequest("update", {
      data: { id: schedule.id, status: nextStatus },
    });
    await loadSchedules();
    showToast(nextStatus === "완료" ? "할 일을 완료했어요!" : "완료 표시를 되돌렸어요.");
  } catch (error) {
    showToast(error.message || "완료 상태를 바꾸지 못했습니다.");
  }
}

async function deleteCurrentSchedule() {
  const id = elements.form.elements.id.value;
  const schedule = schedules.find((item) => item.id === id);
  if (!schedule) return;
  if (!window.confirm(`‘${schedule.title}’ 일정을 삭제할까요?`)) return;

  setScheduleFormBusy(true);
  try {
    await sendPrivateRequest("delete", { id });
    closeScheduleForm();
    await loadSchedules();
    showToast("일정을 구글 시트에서 삭제했어요.");
  } catch (error) {
    showToast(error.message || "일정을 삭제하지 못했습니다.");
  } finally {
    setScheduleFormBusy(false);
  }
}

function setDefaultFormDates() {
  const start = new Date();
  start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30, 0, 0);
  const due = new Date(start.getTime() + 60 * 60 * 1000);
  elements.form.elements.start.value = toLocalInputValue(start);
  elements.form.elements.due.value = toLocalInputValue(due);
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2800);
}

function openConnectionDialog() {
  elements.connectionForm.reset();
  elements.connectionHelp.textContent = getApiKey()
    ? "새 관리용 키를 입력하면 현재 연결을 바꿀 수 있습니다."
    : "관리용 키는 다른 사람에게 알려 주거나 GitHub에 올리지 마세요.";
  elements.connectionHelp.classList.remove("is-error");
  elements.disconnectButton.classList.toggle("is-hidden", !getApiKey());
  if (!elements.connectionDialog.open) elements.connectionDialog.showModal();
  requestAnimationFrame(() => elements.apiKeyInput.focus());
}

function closeConnectionDialog() {
  elements.connectionDialog.close();
}

async function handleConnectionSubmit(event) {
  event.preventDefault();
  if (!elements.connectionForm.reportValidity()) return;

  const key = elements.apiKeyInput.value.trim();
  setApiKey(key);
  setConnectionBusy(true);
  const connected = await loadSchedules();
  setConnectionBusy(false);

  if (connected) {
    closeConnectionDialog();
    showToast("구글 시트와 연결했어요.");
  }
}

function disconnectScheduleApi() {
  clearApiKey();
  schedules = [];
  renderDashboard();
  updateConnectionState("disconnected");
  closeConnectionDialog();
  showToast("이 기기의 시트 연결을 해제했어요.");
}

function setConnectionBusy(isBusy) {
  elements.apiKeyInput.disabled = isBusy;
  elements.connectButton.disabled = isBusy;
  elements.connectButton.textContent = isBusy ? "연결 중…" : "연결하기";
}

function setScheduleFormBusy(isBusy) {
  elements.form.querySelectorAll("button, input, select, textarea").forEach((control) => {
    control.disabled = isBusy;
  });
}

function updateConnectionState(state) {
  elements.connectionButton.classList.toggle("is-connected", state === "connected");
  elements.connectionButton.classList.toggle("is-loading", state === "loading");
  elements.connectionLabel.textContent = state === "connected"
    ? "구글 시트 연결됨"
    : state === "loading"
      ? "일정 불러오는 중"
      : "시트 연결 필요";
}

function setConnectionError(message) {
  elements.connectionHelp.textContent = message;
  elements.connectionHelp.classList.add("is-error");
}

function getApiKey() {
  try {
    const savedKey = window.localStorage.getItem(API_KEY_STORAGE_NAME);
    if (savedKey) return savedKey;

    const previousSessionKey = window.sessionStorage.getItem(API_KEY_STORAGE_NAME);
    if (previousSessionKey) {
      window.localStorage.setItem(API_KEY_STORAGE_NAME, previousSessionKey);
      window.sessionStorage.removeItem(API_KEY_STORAGE_NAME);
      return previousSessionKey;
    }

    return memoryApiKey;
  } catch (error) {
    return memoryApiKey;
  }
}

function setApiKey(value) {
  memoryApiKey = String(value || "");
  try {
    window.localStorage.setItem(API_KEY_STORAGE_NAME, memoryApiKey);
    window.sessionStorage.removeItem(API_KEY_STORAGE_NAME);
  } catch (error) {
    // file:// 미리보기처럼 저장소를 쓸 수 없는 환경에서는 메모리에만 보관합니다.
  }
}

function clearApiKey() {
  memoryApiKey = "";
  try {
    window.localStorage.removeItem(API_KEY_STORAGE_NAME);
    window.sessionStorage.removeItem(API_KEY_STORAGE_NAME);
  } catch (error) {
    // 저장소를 쓸 수 없는 환경에서는 메모리 값만 비웁니다.
  }
}

async function sendPrivateRequest(action, payload = {}) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw createApiError("API_KEY_REQUIRED", "구글 시트 연결이 필요합니다.");
  }

  const requestId = createRequestId();
  const requestBody = {
    action,
    requestId,
    apiKey,
    ...payload,
  };

  try {
    await fetch(SCHEDULE_API_URL, {
      method: "POST",
      mode: "no-cors",
      headers: {
        "Content-Type": "text/plain;charset=UTF-8",
      },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    throw createApiError("NETWORK_ERROR", "웹 앱으로 요청을 보내지 못했습니다. 인터넷 연결을 확인해 주세요.");
  }

  try {
    return await waitForRequestResult(requestId);
  } catch (error) {
    if (error.code === "UNAUTHORIZED") {
      clearApiKey();
      updateConnectionState("disconnected");
    }
    throw error;
  }
}

async function waitForRequestResult(requestId) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = await jsonpRequest({ action: "status", requestId });

    if (result && result.pending) {
      await wait(350 + attempt * 80);
      continue;
    }

    if (result && result.ok) return result.data || {};

    if (result && result.error && result.error.code === "RESULT_NOT_FOUND" && attempt < 3) {
      await wait(350);
      continue;
    }

    const error = result && result.error ? result.error : {};
    throw createApiError(error.code || "REQUEST_FAILED", error.message || "일정을 처리하지 못했습니다.");
  }

  throw createApiError("REQUEST_TIMEOUT", "처리 시간이 길어지고 있습니다. 잠시 후 다시 시도해 주세요.");
}

function jsonpRequest(parameters) {
  return new Promise((resolve, reject) => {
    const callbackName = `scheduleCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(createApiError("NETWORK_TIMEOUT", "웹 앱 응답을 확인하지 못했습니다."));
    }, 10000);

    function cleanup() {
      window.clearTimeout(timeoutId);
      script.remove();
      try {
        delete window[callbackName];
      } catch (error) {
        window[callbackName] = undefined;
      }
    }

    window[callbackName] = (result) => {
      cleanup();
      resolve(result);
    };

    script.onerror = () => {
      cleanup();
      reject(createApiError("NETWORK_ERROR", "웹 앱 결과를 불러오지 못했습니다."));
    };

    const query = new URLSearchParams({
      ...parameters,
      callback: callbackName,
      cacheBust: String(Date.now()),
    });
    script.src = `${SCHEDULE_API_URL}?${query.toString()}`;
    document.head.appendChild(script);
  });
}

function createRequestId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID().replaceAll("-", "");
  }
  return `request_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
}

function createApiError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function handleUnexpectedError(error) {
  updateConnectionState("disconnected");
  showToast(error && error.message ? error.message : "화면을 준비하는 중 오류가 발생했습니다.");
}

function getTypeMeta(type) {
  return TYPE_META[type] || TYPE_META.개인;
}

function startOfDay(date) {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  return result;
}

function getWeekStart(date) {
  const result = startOfDay(date);
  const day = result.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + mondayOffset);
  return result;
}

function addDays(date, amount) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
}

function sameDay(left, right) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function differenceInDays(future, base) {
  const futureDay = startOfDay(future);
  const baseDay = startOfDay(base);
  return Math.max(0, Math.round((futureDay - baseDay) / 86_400_000));
}

function formatDday(value) {
  const days = differenceInDays(new Date(value), today);
  return days === 0 ? "D-DAY" : `D-${days}`;
}

function formatTime(value) {
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatWeekDate(value) {
  const date = new Date(value);
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()}일`;
}

function formatFullDate(value) {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    weekday: "short",
  }).format(new Date(value));
}

function formatHours(value) {
  return value % 1 === 0 ? String(value) : value.toFixed(1);
}

function toLocalInputValue(value) {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
