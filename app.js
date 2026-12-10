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
  visitorCount: document.querySelector("#visitor-count"),
  loadState: document.querySelector("#load-state"),
  refreshButton: document.querySelector("#refresh-button"),
  lastUpdated: document.querySelector("#last-updated"),
  bookingCheckIn: document.querySelector("#booking-check-in"),
  bookingCheckOut: document.querySelector("#booking-check-out"),
  bookingRoomCount: document.querySelector("#booking-room-count"),
  bookingStatus: document.querySelector("#booking-status"),
  bookingDetails: document.querySelector("#booking-details"),
  bookingRateSummary: document.querySelector("#booking-rate-summary"),
  bookingTotal: document.querySelector("#booking-total"),
  bookingTotalLabel: document.querySelector("#booking-total-label"),
  bookingWhatsApp: document.querySelector("#booking-whatsapp"),
  locationMap: document.querySelector("#location-map"),
  locationLink: document.querySelector("#location-link"),
  shareLocationButton: document.querySelector("#share-location-button"),
  shareLocationStatus: document.querySelector("#share-location-status"),
};

let records = [];
let selectedDateKey = "";
let visibleMonth = new Date();
let hasCalendarData = false;
const AUTO_REFRESH_INTERVAL_MS = 30000;
const DAY_MS = 86400000;
const WHATSAPP_NUMBER = "6285754898215";
const HOLIDAY_SURCHARGE = 100000;
const SPECIAL_RATE_DATE = "2026-12-31";
const SPECIAL_NIGHTLY_RATE = 230000;
const LOCATION_MARKERS = [
  { name: "Penginapan Hasa", latitude: 0.898158, longitude: 108.963624, labelDirection: "top" },
  { name: "Singkawang Grand Mall", latitude: 0.8985222, longitude: 108.9693142, labelDirection: "right" },
  { name: "Three Koi", latitude: 0.8958369625862289, longitude: 108.96585297650596, labelDirection: "left" },
  { name: "Tugu AI", latitude: 0.8926578960036828, longitude: 108.96358816452178, labelDirection: "bottom" },
];
const BROOM_ICON = '<svg class="broom-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 3-9 9"/><path d="m10 12-5 1-3 6 5 2 3-5z"/><path d="m2 19 5 2"/></svg>';
let autoRefreshTimer = null;
visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat("id-ID").format(value) : "—";
}

async function loadTodayVisitorCount() {
  try {
    const response = await fetch("/api/visitors", {
      method: "POST",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || `Server merespons ${response.status}.`);
    }
    if (!Number.isSafeInteger(result.count) || result.count < 1) {
      throw new Error("Jumlah pengunjung yang diterima tidak valid.");
    }

    elements.visitorCount.textContent = `Pengunjung hari ini: ${formatNumber(result.count)}`;
  } catch (error) {
    console.error("Gagal memuat jumlah pengunjung hari ini:", error);
    elements.visitorCount.textContent = "Pengunjung hari ini: —";
    elements.visitorCount.title = "Jumlah pengunjung tidak dapat dimuat.";
  }
}

function getLevel(rate) {
  if (rate >= 70) return "high";
  if (rate >= 40) return "medium";
  return "low";
}

function getRecordMap() {
  return new Map(records.map((record) => [record.date, record]));
}

function parseDateKey(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const [, year, month, day] = match;
  const timestamp = Date.UTC(Number(year), Number(month) - 1, Number(day));
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() !== Number(month) - 1
    || date.getUTCDate() !== Number(day)
  ) return null;
  return timestamp;
}

function dateKeyFromTimestamp(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function addDaysToDateKey(value, days) {
  const timestamp = parseDateKey(value);
  return timestamp === null ? "" : dateKeyFromTimestamp(timestamp + days * DAY_MS);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatBookingDate(value) {
  const timestamp = parseDateKey(value);
  return timestamp === null
    ? value
    : new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(timestamp));
}

function isHolidayNight(timestamp) {
  const date = new Date(timestamp);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return (month === 12 && day >= 24) || (month === 1 && day <= 4);
}

function getStayAvailability(checkInTimestamp, nights, roomCount) {
  const dataByDate = getRecordMap();
  let availableForEntireStay = null;

  for (let night = 0; night < nights; night += 1) {
    const dateKey = dateKeyFromTimestamp(checkInTimestamp + night * DAY_MS);
    const record = dataByDate.get(dateKey);
    if (!record) return "unknown";

    const availableRooms = Object.entries(record.rooms)
      .filter(([, occupied]) => !occupied)
      .map(([room]) => room);
    availableForEntireStay = availableForEntireStay === null
      ? availableRooms
      : availableForEntireStay.filter((room) => availableRooms.includes(room));
  }

  return availableForEntireStay.length >= roomCount ? "available" : "unavailable";
}

function renderBookingQuote() {
  elements.bookingWhatsApp.hidden = true;
  elements.bookingDetails.hidden = true;
  elements.bookingStatus.className = "booking-status";

  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;
  if (!checkInValue || !checkOutValue) {
    elements.bookingStatus.textContent = "Pilih tanggal menginap untuk melihat estimasi.";
    return;
  }

  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  if (checkInTimestamp === null || checkOutTimestamp === null || checkOutTimestamp <= checkInTimestamp) {
    elements.bookingStatus.textContent = "Tanggal check-out harus setelah tanggal check-in.";
    elements.bookingStatus.classList.add("unavailable");
    return;
  }

  const nights = (checkOutTimestamp - checkInTimestamp) / DAY_MS;
  const roomCount = Number(elements.bookingRoomCount.value);
  if (!Number.isInteger(roomCount) || roomCount < 1 || roomCount > 12) {
    elements.bookingStatus.textContent = "Jumlah kamar tidak valid.";
    elements.bookingStatus.classList.add("unavailable");
    return;
  }

  if (nights > 14) {
    elements.bookingRateSummary.textContent = `${nights} malam · ${roomCount} kamar · Tarif bulanan.`;
    elements.bookingTotalLabel.textContent = "Tarif dan ketersediaan";
    elements.bookingTotal.textContent = "Konfirmasi via WhatsApp";
    elements.bookingDetails.hidden = false;
    elements.bookingStatus.textContent = "Masa inap lebih dari 14 malam dihitung bulanan. Harga dan ketersediaan kamar perlu dikonfirmasi melalui WhatsApp.";
    elements.bookingStatus.classList.add("unknown");
    const message = [
      "Halo Penginapan Hasa, saya ingin menanyakan pemesanan bulanan.",
      `Check-in: ${formatBookingDate(checkInValue)}`,
      `Check-out: ${formatBookingDate(checkOutValue)}`,
      `Jumlah kamar: ${roomCount}`,
      `Lama menginap: ${nights} malam`,
      "Mohon informasikan tarif bulanan dan konfirmasi ketersediaan kamar.",
    ].join("\n");
    elements.bookingWhatsApp.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
    elements.bookingWhatsApp.hidden = false;
    return;
  }

  elements.bookingTotalLabel.textContent = "Estimasi total";
  let holidayNights = 0;
  let specialRateNights = 0;
  for (let night = 0; night < nights; night += 1) {
    const nightTimestamp = checkInTimestamp + night * DAY_MS;
    if (isHolidayNight(nightTimestamp)) holidayNights += 1;
    if (dateKeyFromTimestamp(nightTimestamp) === SPECIAL_RATE_DATE) specialRateNights += 1;
  }
  const isShortHolidayStay = holidayNights > 0 && nights <= 2;
  const nightlyRate = isShortHolidayStay
    ? 200000
    : nights <= 2 ? 180000 : nights <= 7 ? 150000 : 100000;
  const holidaySurcharge = holidayNights > 0 && nights > 2 ? HOLIDAY_SURCHARGE : 0;
  const regularRateNights = nights - specialRateNights;
  const rateDetails = [];
  if (specialRateNights > 0) {
    rateDetails.push(`${specialRateNights} malam × ${formatCurrency(SPECIAL_NIGHTLY_RATE)} per kamar (31 Desember 2026)`);
  }
  if (regularRateNights > 0) {
    rateDetails.push(`${regularRateNights} malam × ${formatCurrency(nightlyRate)} per kamar`);
  }
  if (holidaySurcharge > 0) {
    rateDetails.push(`Biaya hari libur ${formatCurrency(HOLIDAY_SURCHARGE)} sekali per pesanan`);
  }
  const total = (regularRateNights * nightlyRate + specialRateNights * SPECIAL_NIGHTLY_RATE) * roomCount + holidaySurcharge;
  elements.bookingRateSummary.textContent = specialRateNights > 0
    ? `${nights} malam · ${roomCount} kamar.`
    : `${nights} malam · ${roomCount} kamar · ${rateDetails.join(" + ")}.`;
  elements.bookingTotal.textContent = formatCurrency(total);
  elements.bookingDetails.hidden = false;

  if (roomCount > 2) {
    elements.bookingStatus.textContent = "Estimasi harga saja; ketersediaan lebih dari 2 kamar perlu dikonfirmasi manual.";
    elements.bookingStatus.classList.add("unknown");
    return;
  }

  if (!hasCalendarData) {
    elements.bookingStatus.textContent = "Belum dapat mengecek ketersediaan. Muat ulang data lalu coba lagi.";
    elements.bookingStatus.classList.add("unknown");
    return;
  }

  const availability = getStayAvailability(checkInTimestamp, nights, roomCount);
  if (availability === "unknown") {
    elements.bookingStatus.textContent = "Data ketersediaan untuk sebagian tanggal belum tersedia. Hubungi kami untuk konfirmasi.";
    elements.bookingStatus.classList.add("unknown");
    return;
  }
  if (availability === "unavailable") {
    elements.bookingStatus.textContent = "Kamar tidak tersedia untuk seluruh rentang tanggal tersebut.";
    elements.bookingStatus.classList.add("unavailable");
    return;
  }

  elements.bookingStatus.textContent = `Tersedia untuk ${nights} malam.`;
  elements.bookingStatus.classList.add("available");
  const message = [
    "Halo Penginapan Hasa, saya ingin memesan kamar.",
    `Check-in: ${formatBookingDate(checkInValue)}`,
    `Check-out: ${formatBookingDate(checkOutValue)}`,
    `Jumlah kamar: ${roomCount}`,
    `Lama menginap: ${nights} malam`,
    `Rincian harga: ${rateDetails.join(" + ")}`,
    `Estimasi total: ${formatCurrency(total)}`,
    "Mohon konfirmasi pemesanan ini.",
  ].join("\n");
  elements.bookingWhatsApp.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  elements.bookingWhatsApp.hidden = false;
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
    if (key < todayKey) {
      cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
      continue;
    }

    const record = dataByDate.get(key);
    const classes = ["calendar-day"];
    if (key === selectedDateKey) classes.push("selected");
    if (key === todayKey) classes.push("today");
    if (!record) classes.push("no-data");
    if (record) classes.push(`level-${getLevel(record.totalOccupancy)}`);

    const availableRooms = record ? record.totalCapacity - record.totalOccupied : 0;
    const roomsToClean = record
      ? Object.values(record.roomsToClean).filter(Boolean).length
      : 0;
    const availabilityLabel = availableRooms === 0
      ? "Kamar full"
      : `Tersedia ${formatNumber(availableRooms)}`;
    const cleaningLabel = roomsToClean > 0
      ? `${roomsToClean} kamar perlu dibersihkan/disiapkan`
      : "";
    const cleaningIndicator = cleaningLabel
      ? `<span class="cleaning-indicator" title="${cleaningLabel}">${BROOM_ICON}</span>`
      : "";
    const summary = record
      ? `<span class="day-summary"><span class="day-occupancy">${availabilityLabel}</span><span class="day-bar"><i style="width:${Math.max(0, Math.min(100, record.totalOccupancy))}%"></i></span></span>`
      : '<span class="day-summary"><span class="day-occupancy">Tidak ada data</span></span>';
    const label = record
      ? `${fullDateFormatter.format(date)}: ${availabilityLabel}${cleaningLabel ? `; ${cleaningLabel}` : ""}`
      : `${fullDateFormatter.format(date)}: tidak ada data`;

    cells.push(
      `<button class="${classes.join(" ")}" type="button" data-date="${key}" aria-label="${label}" aria-pressed="${key === selectedDateKey}"><span class="day-header"><span class="day-number">${day}</span>${cleaningIndicator}</span>${summary}</button>`,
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

function renderLocationMap() {
  if (typeof L === "undefined") {
    elements.locationMap.textContent = "Peta tidak dapat dimuat. Gunakan tautan Google Maps di atas.";
    return;
  }

  const map = L.map(elements.locationMap, { scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const bounds = L.latLngBounds(
    LOCATION_MARKERS.map(({ latitude, longitude }) => [latitude, longitude]),
  );
  const popup = L.popup();
  LOCATION_MARKERS.forEach(({ name, latitude, longitude, labelDirection }) => {
    const markerOptions = { title: name, alt: name };
    if (name === "Penginapan Hasa") {
      markerOptions.icon = L.divIcon({
        className: "hasa-location-marker",
        html: '<svg class="hasa-location-pin" viewBox="0 0 32 42" role="img" aria-label="Penginapan Hasa"><path d="M16 1C7.72 1 1 7.72 1 16c0 11.25 15 25 15 25s15-13.75 15-25C31 7.72 24.28 1 16 1Z"/><circle cx="16" cy="16" r="5.5"/></svg>',
        iconSize: [32, 42],
        iconAnchor: [16, 41],
      });
    }

    L.marker([latitude, longitude], markerOptions)
      .addTo(map)
      .bindTooltip(name, {
        permanent: true,
        direction: labelDirection,
        offset: [0, -8],
        className: "location-marker-label",
      })
      .on("click", () => {
        popup
          .setLatLng([latitude, longitude])
          .setContent(`<strong>${name}</strong>`)
          .openOn(map);
      });
  });
  map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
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
    if (records.some((record) => (
      !record.rooms
      || typeof record.rooms.Almaheera !== "boolean"
      || typeof record.rooms.Deenaya !== "boolean"
      || !record.roomsToClean
      || typeof record.roomsToClean.Almaheera !== "boolean"
      || typeof record.roomsToClean.Deenaya !== "boolean"
    ))) {
      throw new Error("Format data kamar dari endpoint kalender tidak valid.");
    }
    records.sort((left, right) => left.date.localeCompare(right.date));
    hasCalendarData = true;
    elements.lastUpdated.textContent = `Terakhir diperbarui ${new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
    setDefaultSelection();
    render();
    renderBookingQuote();
  } catch (error) {
    hasCalendarData = false;
    elements.loadState.textContent = error.message;
    elements.loadState.hidden = false;
    elements.lastUpdated.textContent = "Gagal memuat data";
    renderBookingQuote();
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

async function shareLocation() {
  const shareData = {
    title: "Lokasi Penginapan Hasa",
    text: "Lokasi Penginapan Hasa di Singkawang.",
    url: elements.locationLink.href,
  };
  elements.shareLocationButton.disabled = true;

  try {
    if (typeof navigator.share === "function") {
      await navigator.share(shareData);
      elements.shareLocationStatus.textContent = "Lokasi berhasil dibagikan.";
    } else if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(shareData.url);
      elements.shareLocationStatus.textContent = "Tautan lokasi berhasil disalin.";
    } else {
      elements.shareLocationStatus.textContent = "Browser tidak mendukung berbagi atau menyalin tautan lokasi.";
    }
  } catch (error) {
    if (error && error.name === "AbortError") {
      elements.shareLocationStatus.textContent = "Berbagi lokasi dibatalkan.";
    } else {
      console.error("Gagal membagikan lokasi:", error);
      elements.shareLocationStatus.textContent = "Lokasi gagal dibagikan. Silakan coba tautan Google Maps.";
    }
  } finally {
    elements.shareLocationStatus.hidden = false;
    elements.shareLocationButton.disabled = false;
  }
}

elements.shareLocationButton.addEventListener("click", shareLocation);
renderLocationMap();

function updateCheckoutMinimum() {
  const checkInValue = elements.bookingCheckIn.value;
  const minimum = checkInValue
    ? addDaysToDateKey(checkInValue, 1)
    : addDaysToDateKey(dateKey(new Date()), 1);
  elements.bookingCheckOut.min = minimum;
  if (elements.bookingCheckOut.value && elements.bookingCheckOut.value < minimum) {
    elements.bookingCheckOut.value = "";
  }
}

elements.bookingCheckIn.min = dateKey(new Date());
updateCheckoutMinimum();
elements.bookingCheckIn.addEventListener("change", () => {
  updateCheckoutMinimum();
  renderBookingQuote();
});
elements.bookingCheckOut.addEventListener("change", renderBookingQuote);
elements.bookingRoomCount.addEventListener("change", renderBookingQuote);
renderBookingQuote();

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
loadTodayVisitorCount();
startAutoRefresh();
