const TYPE_META = {
  수업: { color: "#cfe0f5", label: "수업" },
  과제: { color: "#dcd5f5", label: "과제" },
  시험: { color: "#f3c8d2", label: "시험" },
  공부: { color: "#cfe9d6", label: "공부" },
  개인: { color: "#f8e7a6", label: "개인" },
};

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
const today = startOfDay(new Date());
let schedules = createDemoSchedules();
let activeFilter = "all";
let toastTimer;

const elements = {
  todayLabel: document.querySelector("#today-label"),
  welcomeMessage: document.querySelector("#welcome-message"),
  weekStrip: document.querySelector("#week-strip"),
  todayList: document.querySelector("#today-list"),
  todayCount: document.querySelector("#today-count"),
  weekList: document.querySelector("#week-list"),
  examList: document.querySelector("#exam-list"),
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
  toast: document.querySelector("#toast"),
};

initialize();

function initialize() {
  renderDateHeader();
  renderWeekStrip();
  renderDashboard();
  setDefaultFormDates();
  bindEvents();
}

function bindEvents() {
  document.querySelectorAll("[data-open-form]").forEach((button) => {
    button.addEventListener("click", () => openScheduleForm());
  });

  document.querySelectorAll("[data-close-form]").forEach((button) => {
    button.addEventListener("click", closeScheduleForm);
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

  elements.examList.innerHTML = upcomingExams.length
    ? upcomingExams.map((exam, index) => {
        const dday = differenceInDays(new Date(exam.due), today);
        const colors = ["#f3c8d2", "#dcd5f5", "#cfe0f5"];
        return `
          <div class="exam-item" style="--item-color: ${colors[index % colors.length]}">
            <span class="exam-dday">${dday === 0 ? "D-DAY" : `D-${dday}`}</span>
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

function handleFormSubmit(event) {
  event.preventDefault();
  if (!elements.form.reportValidity()) return;

  const formData = new FormData(elements.form);
  const id = formData.get("id") || `demo-${Date.now()}`;
  const existingIndex = schedules.findIndex((item) => item.id === id);
  const schedule = {
    id,
    title: String(formData.get("title")).trim(),
    type: String(formData.get("type")),
    subject: String(formData.get("subject")).trim(),
    start: new Date(String(formData.get("start"))).toISOString(),
    due: new Date(String(formData.get("due"))).toISOString(),
    priority: String(formData.get("priority")),
    status: String(formData.get("status")),
    memo: String(formData.get("memo")).trim(),
    source: "앱",
    isPublic: formData.get("isPublic") === "on",
  };

  if (new Date(schedule.due) < new Date(schedule.start)) {
    showToast("마감 시각은 시작 시각보다 늦어야 해요.");
    return;
  }

  if (existingIndex >= 0) {
    schedules[existingIndex] = schedule;
    showToast("일정을 수정했어요. 현재는 샘플 화면에만 반영됩니다.");
  } else {
    schedules.push(schedule);
    showToast("일정을 추가했어요. 현재는 샘플 화면에만 반영됩니다.");
  }

  closeScheduleForm();
  renderDashboard();
}

function toggleScheduleComplete(id) {
  const schedule = schedules.find((item) => item.id === id);
  if (!schedule) return;
  schedule.status = schedule.status === "완료" ? "예정" : "완료";
  renderDashboard();
  showToast(schedule.status === "완료" ? "할 일을 완료했어요!" : "완료 표시를 되돌렸어요.");
}

function deleteCurrentSchedule() {
  const id = elements.form.elements.id.value;
  const schedule = schedules.find((item) => item.id === id);
  if (!schedule) return;
  if (!window.confirm(`‘${schedule.title}’ 일정을 삭제할까요?`)) return;

  schedules = schedules.filter((item) => item.id !== id);
  closeScheduleForm();
  renderDashboard();
  showToast("일정을 삭제했어요.");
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

function createDemoSchedules() {
  return [
    makeSchedule("demo-1", "영어 단어 테스트", "시험", "영어", 0, 8, 40, 9, 10, "높음", "예정", "앱", false),
    makeSchedule("demo-2", "수학 함수 문제집", "과제", "수학", 0, 16, 30, 17, 30, "높음", "예정", "채팅", true),
    makeSchedule("demo-3", "과학 탐구 보고서 정리", "공부", "과학", 0, 19, 0, 20, 30, "보통", "예정", "앱", false),
    makeSchedule("demo-4", "문학 작품 분석 노트", "과제", "국어", 1, 18, 0, 19, 0, "보통", "예정", "앱", true),
    makeSchedule("demo-5", "수학 모의고사 오답", "공부", "수학", 2, 20, 0, 21, 20, "높음", "완료", "채팅", false),
    makeSchedule("demo-6", "한국사 수행평가 자료 조사", "과제", "한국사", 3, 18, 30, 20, 0, "높음", "예정", "앱", false),
    makeSchedule("demo-7", "과학 단원 평가", "시험", "과학", 4, 10, 0, 10, 50, "높음", "예정", "채팅", false),
    makeSchedule("demo-8", "영어 듣기 복습", "공부", "영어", -1, 19, 0, 19, 40, "낮음", "완료", "앱", false),
    makeSchedule("demo-9", "수학 기말고사", "시험", "수학", 11, 9, 0, 10, 0, "높음", "예정", "앱", false),
  ];
}

function makeSchedule(id, title, type, subject, dayOffset, startHour, startMinute, dueHour, dueMinute, priority, status, source, isPublic) {
  const start = addDays(today, dayOffset);
  start.setHours(startHour, startMinute, 0, 0);
  const due = addDays(today, dayOffset);
  due.setHours(dueHour, dueMinute, 0, 0);
  return {
    id,
    title,
    type,
    subject,
    start: start.toISOString(),
    due: due.toISOString(),
    priority,
    status,
    memo: "",
    source,
    isPublic,
  };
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
