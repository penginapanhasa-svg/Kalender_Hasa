const monthFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
});
const fullDateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const elements = {
  monthLabel: document.querySelector("#month-label"),
  calendarGrid: document.querySelector("#calendar-grid"),
  loadState: document.querySelector("#load-state"),
  refreshButton: document.querySelector("#refresh-button"),
  todayDate: document.querySelector("#today-date"),
  todayAvailableCount: document.querySelector("#today-available-count"),
  todayAlmaheera: document.querySelector("#today-almaheera"),
  todayDeenaya: document.querySelector("#today-deenaya"),
  lastUpdated: document.querySelector("#last-updated"),
};

let records = [];
let selectedDateKey = "";
let visibleMonth = new Date();
const AUTO_REFRESH_INTERVAL_MS = 30000;
let autoRefreshTimer = null;
visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

elements.todayDate.textContent = fullDateFormatter.format(new Date(`${dateKey(new Date())}T12:00:00`));

function formatNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat("id-ID").format(value) : "—";
}

function getLevel(rate) {
  if (rate >= 70) return "high";
  if (rate >= 40) return "medium";
  return "low";
}

function getRecordMap() {
  return new Map(records.map((record) => [record.date, record]));
}

function updateRoomStatus(element, occupied) {
  element.textContent = occupied ? "Terisi" : "Tersedia";
  element.classList.toggle("occupied", occupied);
  element.classList.toggle("available", !occupied);
}

function clearRoomStatus(element) {
  element.textContent = "Tidak ada data";
  element.classList.remove("occupied", "available");
}

function renderTodayAvailability() {
  const today = dateKey(new Date());
  const record = records.find((item) => item.date === today);
  elements.todayDate.textContent = fullDateFormatter.format(new Date(`${today}T12:00:00`));

  if (!record) {
    elements.todayAvailableCount.textContent = "—";
    clearRoomStatus(elements.todayAlmaheera);
    clearRoomStatus(elements.todayDeenaya);
    return;
  }

  elements.todayAvailableCount.textContent = formatNumber(record.totalCapacity - record.totalOccupied);
  updateRoomStatus(elements.todayAlmaheera, record.rooms.Almaheera);
  updateRoomStatus(elements.todayDeenaya, record.rooms.Deenaya);
}

function selectRecord(record) {
  selectedDateKey = record.date;
  renderCalendar();
}

function clearSelection(date = "") {
  selectedDateKey = date;
  renderCalendar();
}

function showMonth(year, month) {
  visibleMonth = new Date(year, month, 1);
  const targetYear = visibleMonth.getFullYear();
  const targetMonth = visibleMonth.getMonth();
  const record = records.find((item) => {
    const date = new Date(`${item.date}T12:00:00`);
    return date.getFullYear() === targetYear && date.getMonth() === targetMonth;
  });

  if (record) {
    selectRecord(record);
  } else {
    clearSelection();
    render();
  }
}

function renderCalendar() {
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const firstDayOffset = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = dateKey(new Date());
  const dataByDate = getRecordMap();
  const cells = [];

  elements.monthLabel.textContent = monthFormatter.format(visibleMonth);

  for (let index = 0; index < firstDayOffset; index += 1) {
    cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const key = dateKey(date);
    const record = dataByDate.get(key);
    const classes = ["calendar-day"];
    if (key === selectedDateKey) classes.push("selected");
    if (key === todayKey) classes.push("today");
    if (!record) classes.push("no-data");
    if (record) classes.push(`level-${getLevel(record.totalOccupancy)}`);

    const availableRooms = record ? record.totalCapacity - record.totalOccupied : 0;
    const availabilityLabel = availableRooms === 0
      ? "Kamar full"
      : `Tersedia ${formatNumber(availableRooms)}`;
    const summary = record
      ? `<span class="day-summary"><span class="day-occupancy">${availabilityLabel}</span><span class="day-bar"><i style="width:${Math.max(0, Math.min(100, record.totalOccupancy))}%"></i></span></span>`
      : '<span class="day-summary"><span class="day-occupancy">Tidak ada data</span></span>';
    const label = record
      ? `${fullDateFormatter.format(date)}: ${availabilityLabel}`
      : `${fullDateFormatter.format(date)}: tidak ada data`;

    cells.push(
      `<button class="${classes.join(" ")}" type="button" data-date="${key}" aria-label="${label}" aria-pressed="${key === selectedDateKey}"><span class="day-number">${day}</span>${summary}</button>`,
    );
  }

  while (cells.length % 7 !== 0) {
    cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  }

  elements.calendarGrid.innerHTML = cells.join("");
  elements.calendarGrid.querySelectorAll("button[data-date]").forEach((button) => {
    button.addEventListener("click", () => {
      const record = dataByDate.get(button.dataset.date);
      if (record) selectRecord(record);
      else {
        clearSelection(button.dataset.date);
      }
    });
  });
}

function render() {
  renderCalendar();
}

function setDefaultSelection() {
  const today = dateKey(new Date());
  const todayRecord = records.find((record) => record.date === today);
  const latest = records[records.length - 1];
  const firstForMonth = records.find((record) => {
    const date = new Date(`${record.date}T12:00:00`);
    return date.getFullYear() === visibleMonth.getFullYear()
      && date.getMonth() === visibleMonth.getMonth();
  });
  const initial = todayRecord || firstForMonth || latest;
  if (!initial) return;

  const date = new Date(`${initial.date}T12:00:00`);
  visibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  selectRecord(initial);
}

async function loadData() {
  elements.refreshButton.disabled = true;
  elements.loadState.hidden = true;
  elements.refreshButton.classList.add("loading");

  try {
    let response;
    try {
      response = await fetch(`/api/calendar?ts=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
    } catch {
      throw new Error("Server kalender tidak berjalan. Jalankan `python dev_server.py` atau `npx vercel dev`.");
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error("Endpoint kalender tidak valid. Jangan buka index.html langsung; jalankan `python dev_server.py` atau `npx vercel dev`.");
    }
    if (!response.ok) throw new Error(payload.error || "Data spreadsheet tidak dapat dimuat.");
    if (!Array.isArray(payload.records) || payload.records.length === 0) {
      throw new Error("Spreadsheet belum memiliki data kalender yang bisa ditampilkan.");
    }

    records = payload.records;
    if (records.some((record) => !record.rooms || typeof record.rooms.Almaheera !== "boolean" || typeof record.rooms.Deenaya !== "boolean")) {
      throw new Error("Format data kamar dari endpoint kalender tidak valid.");
    }
    records.sort((left, right) => left.date.localeCompare(right.date));
    elements.lastUpdated.textContent = `Terakhir diperbarui ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
    renderTodayAvailability();
    setDefaultSelection();
    render();
  } catch (error) {
    elements.loadState.textContent = error.message;
    elements.loadState.hidden = false;
    elements.lastUpdated.textContent = "Gagal memuat data";
  } finally {
    elements.refreshButton.disabled = false;
    elements.refreshButton.classList.remove("loading");
  }
}

document.querySelector("#previous-month").addEventListener("click", () => {
  showMonth(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1);
});
document.querySelector("#next-month").addEventListener("click", () => {
  showMonth(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1);
});
document.querySelector("#current-month").addEventListener("click", () => {
  const now = new Date();
  const record = records.find((item) => item.date === dateKey(now));
  if (record) {
    visibleMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    selectRecord(record);
  } else {
    showMonth(now.getFullYear(), now.getMonth());
  }
});
elements.refreshButton.addEventListener("click", loadData);

function startAutoRefresh() {
  if (autoRefreshTimer) window.clearInterval(autoRefreshTimer);
  autoRefreshTimer = window.setInterval(() => {
    if (document.visibilityState === "visible") loadData();
  }, AUTO_REFRESH_INTERVAL_MS);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") loadData();
});

window.addEventListener("online", loadData);

loadData();
startAutoRefresh();
