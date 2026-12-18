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
  lastUpdated: document.querySelector("#last-updated"),
  bookingCheckIn: document.querySelector("#booking-check-in"),
  bookingCheckOut: document.querySelector("#booking-check-out"),
  bookingCheckInPreview: document.querySelector("#booking-check-in-preview"),
  bookingCheckOutPreview: document.querySelector("#booking-check-out-preview"),
  bookingRoomCount: document.querySelector("#booking-room-count"),
  bookingRoomField: document.querySelector("#booking-room-field"),
  bookingStatus: document.querySelector("#booking-status"),
  bookingDetails: document.querySelector("#booking-details"),
  bookingRateSummary: document.querySelector("#booking-rate-summary"),
  bookingTotal: document.querySelector("#booking-total"),
  bookingTotalLabel: document.querySelector("#booking-total-label"),
  bookingWhatsApp: document.querySelector("#booking-whatsapp"),
  calendarHelp: document.querySelector("#calendar-help"),
  calendarQuickBar: document.querySelector("#calendar-quick-bar"),
  calendarQuickDates: document.querySelector("#calendar-quick-dates"),
  calendarQuickPrice: document.querySelector("#calendar-quick-price"),
  calendarRoomCount: document.querySelector("#calendar-room-count"),
  calendarRoomField: document.querySelector("#calendar-room-field"),
  calendarResetDates: document.querySelector("#calendar-reset-dates"),
  calendarQuickWhatsApp: document.querySelector("#calendar-quick-whatsapp"),
  locationMap: document.querySelector("#location-map"),
  locationLink: document.querySelector("#location-link"),
  navigateNowLink: document.querySelector("#navigate-now-link"),
  checkDistanceButton: document.querySelector("#check-distance-button"),
  shareLocationButton: document.querySelector("#share-location-button"),
  shareLocationStatus: document.querySelector("#share-location-status"),
};
const mascotElements = {
  widget: document.querySelector("#mascot-widget"),
  bubble: document.querySelector("#mascot-bubble"),
  message: document.querySelector("#mascot-message"),
  toggle: document.querySelector("#mascot-toggle"),
  close: document.querySelector("#mascot-close"),
};
let mascotCelebrateTimer = null;
let mascotDismissed = false;
let mascotBookingMessage = "";

let records = [];
let selectedDateKey = "";
let visibleMonth = new Date();
let hasCalendarData = false;
let calendarSelectionStage = "checkin";
const AUTO_REFRESH_INTERVAL_MS = 30000;
const DAY_MS = 86400000;
const WHATSAPP_NUMBER = "628980398712";
const HOLIDAY_SURCHARGE = 100000;
const SPECIAL_RATE_DATE = "2026-12-31";
const SPECIAL_NIGHTLY_RATE = 230000;
const SHORT_HOLIDAY_NIGHTLY_RATE = 180000;
const DAILY_WEEKDAY_RATE = 150000;
const DAILY_PEAK_RATE = 180000;
const MEDIUM_STAY_NIGHTLY_RATE = 125000;
const LONG_STAY_NIGHTLY_RATE = 100000;
const PUBLIC_HOLIDAY_DATES = [
  "2027-02-06", // Tahun Baru Imlek
  "2027-03-08", // Hari Suci Nyepi
  "2027-03-10", // Idulfitri 1448 H
  "2027-03-11", // Idulfitri 1448 H
  "2027-03-26", // Wafat Yesus Kristus
  "2027-03-28", // Paskah
  "2027-05-01", // Hari Buruh
  "2027-05-06", // Kenaikan Yesus Kristus
  "2027-05-17", // Iduladha 1448 H
  "2027-05-20", // Waisak
  "2027-06-01", // Hari Lahir Pancasila
  "2027-06-06", // Tahun Baru Islam 1449 H
  "2027-08-15", // Maulid Nabi Muhammad SAW
  "2027-08-17", // Proklamasi Kemerdekaan
];
const LOCATION_MARKERS = [
  { name: "Penginapan Hasa", latitude: 0.898158, longitude: 108.963624, labelDirection: "top" },
  { name: "Singkawang Grand Mall", latitude: 0.8985222, longitude: 108.9693142, labelDirection: "right" },
  { name: "Three Koi", latitude: 0.8958369625862289, longitude: 108.96585297650596, labelDirection: "left" },
  { name: "Tugu AI", latitude: 0.8926578960036828, longitude: 108.96358816452178, labelDirection: "bottom" },
];
let autoRefreshTimer = null;
let locationMapInstance = null;
let userLocationMarker = null;
let userRouteLine = null;
const HASA_COORDS = LOCATION_MARKERS[0];
visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

const HOLIDAY_EVE_DATES = new Set(
  PUBLIC_HOLIDAY_DATES.map((holidayDate) => addDaysToDateKey(holidayDate, -1)),
);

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
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(timestamp));
}

function updateBookingDatePreviews() {
  if (elements.bookingCheckInPreview) {
    const hasCheckIn = Boolean(elements.bookingCheckIn.value);
    elements.bookingCheckInPreview.textContent = hasCheckIn
      ? formatBookingDate(elements.bookingCheckIn.value)
      : "Pilih tanggal check-in";
    elements.bookingCheckInPreview.classList.toggle("has-date", hasCheckIn);
  }
  if (elements.bookingCheckOutPreview) {
    const hasCheckOut = Boolean(elements.bookingCheckOut.value);
    elements.bookingCheckOutPreview.textContent = hasCheckOut
      ? formatBookingDate(elements.bookingCheckOut.value)
      : "Pilih tanggal check-out";
    elements.bookingCheckOutPreview.classList.toggle("has-date", hasCheckOut);
  }
}

function setBookingWhatsApp(message, label = "Konfirmasi via WhatsApp") {
  const waHref = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  elements.bookingWhatsApp.href = waHref;
  elements.bookingWhatsApp.textContent = label;
  elements.bookingWhatsApp.hidden = false;
  if (elements.calendarQuickWhatsApp) {
    elements.calendarQuickWhatsApp.href = waHref;
    elements.calendarQuickWhatsApp.textContent = label;
    elements.calendarQuickWhatsApp.hidden = false;
  }
}

function updateCalendarQuickBar({
  visible = false,
  datesText = "",
  priceText = "",
  unavailable = false,
} = {}) {
  if (!elements.calendarQuickBar) return;
  elements.calendarQuickBar.hidden = !visible;
  elements.calendarQuickBar.classList.toggle("is-unavailable", Boolean(unavailable));
  if (elements.calendarQuickDates) elements.calendarQuickDates.textContent = datesText;
  if (elements.calendarQuickPrice) elements.calendarQuickPrice.textContent = priceText;
}

function updateCalendarHelpText() {
  if (!elements.calendarHelp) return;
  const checkInValue = elements.bookingCheckIn.value;
  if (calendarSelectionStage === "checkout" && checkInValue) {
    elements.calendarHelp.innerHTML = `Check-in: <strong>${formatBookingDate(checkInValue)}</strong> — ketuk tanggal <strong>check-out</strong> di kalender (atau lanjut 1 malam di bawah).`;
  } else {
    elements.calendarHelp.innerHTML = "Ketuk tanggal <strong>check-in</strong> di kalender, lalu ketuk tanggal <strong>check-out</strong> untuk langsung cek harga &amp; pesan.";
  }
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

function updateRoomAttention(active) {
  if (elements.calendarRoomField) {
    elements.calendarRoomField.classList.toggle("is-room-attention", Boolean(active));
  }
  if (elements.bookingRoomField) {
    elements.bookingRoomField.classList.toggle("is-room-attention", Boolean(active));
  }
}

function renderBookingQuote() {
  updateBookingDatePreviews();
  updateCalendarHelpText();
  updateRoomAttention(false);
  if (elements.calendarRoomCount && elements.calendarRoomCount.value !== elements.bookingRoomCount.value) {
    elements.calendarRoomCount.value = elements.bookingRoomCount.value;
  }
  elements.bookingWhatsApp.hidden = true;
  if (elements.calendarQuickWhatsApp) elements.calendarQuickWhatsApp.hidden = true;
  updateCalendarQuickBar({ visible: false });
  elements.bookingDetails.hidden = true;
  elements.bookingStatus.className = "booking-status";

  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;
  if (!checkInValue || !checkOutValue) {
    mascotBookingMessage = "";
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Masukkan tanggal untuk melihat harga dan ketersediaan.";
    return;
  }

  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  if (checkInTimestamp === null || checkOutTimestamp === null || checkOutTimestamp <= checkInTimestamp) {
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Tanggal check-out harus setelah tanggal check-in.";
    elements.bookingStatus.classList.add("unavailable");
    return;
  }

  const nights = (checkOutTimestamp - checkInTimestamp) / DAY_MS;
  updateRoomAttention(true);
  const roomCount = Number(elements.bookingRoomCount.value);
  if (!Number.isInteger(roomCount) || roomCount < 1 || roomCount > 2) {
    elements.bookingStatus.textContent = "Jumlah kamar tidak valid.";
    elements.bookingStatus.classList.add("unavailable");
    return;
  }

  const stayPeriodSummary = `Check-in: ${formatBookingDate(checkInValue)} · Check-out: ${formatBookingDate(checkOutValue)} · ${nights} malam · ${roomCount} kamar`;
  if (nights > 14) {
    elements.bookingRateSummary.textContent = `${stayPeriodSummary} · Tarif bulanan.`;
    elements.bookingTotalLabel.textContent = "Tarif dan ketersediaan";
    elements.bookingTotal.textContent = "Konfirmasi via WhatsApp";
    elements.bookingDetails.hidden = false;
    elements.bookingStatus.textContent = "Masa inap lebih dari 14 malam dihitung bulanan. Harga dan ketersediaan kamar perlu dikonfirmasi melalui WhatsApp.";
    elements.bookingStatus.classList.add("unknown");
    mascotBookingMessage = `Untuk menginap ${nights} malam pakai tarif bulanan ya, langsung klik tombol WhatsApp di atas!`;
    notifyMascot(mascotBookingMessage, { open: !mascotDismissed, mood: "happy" });
    updateCalendarQuickBar({
      visible: true,
      datesText: `${formatBookingDate(checkInValue)} → ${formatBookingDate(checkOutValue)} (${nights} malam · ${roomCount} kamar)`,
      priceText: "Tarif bulanan — konfirmasi via WhatsApp",
    });
    const message = [
      "Halo Penginapan Hasa, saya ingin menanyakan pemesanan bulanan.",
      `Check-in: ${formatBookingDate(checkInValue)}`,
      `Check-out: ${formatBookingDate(checkOutValue)}`,
      `Jumlah kamar: ${roomCount}`,
      `Lama menginap: ${nights} malam`,
      "Mohon informasikan tarif bulanan dan konfirmasi ketersediaan kamar.",
    ].join("\n");
    setBookingWhatsApp(message, "Tanya harga bulanan via WhatsApp");
    return;
  }

  elements.bookingTotalLabel.textContent = `Estimasi total (${roomCount} kamar · ${nights} malam)`;
  let holidayNights = 0;
  const nightTimestamps = [];
  for (let night = 0; night < nights; night += 1) {
    const nightTimestamp = checkInTimestamp + night * DAY_MS;
    nightTimestamps.push(nightTimestamp);
    if (isHolidayNight(nightTimestamp)) holidayNights += 1;
  }
  const isShortHolidayStay = holidayNights > 0 && nights <= 2;
  const holidaySurcharge = holidayNights > 0 && nights > 2 ? HOLIDAY_SURCHARGE : 0;
  const baseStayCostPerRoom = nightTimestamps.reduce((sum, nightTimestamp) => {
    const nightDateKey = dateKeyFromTimestamp(nightTimestamp);
    if (nightDateKey === SPECIAL_RATE_DATE) {
      return sum + SPECIAL_NIGHTLY_RATE;
    }
    if (isShortHolidayStay) {
      return sum + SHORT_HOLIDAY_NIGHTLY_RATE;
    }
    if (nights <= 2) {
      const isPeakDailyNight = new Date(nightTimestamp).getUTCDay() === 6
        || HOLIDAY_EVE_DATES.has(nightDateKey);
      return sum + (isPeakDailyNight ? DAILY_PEAK_RATE : DAILY_WEEKDAY_RATE);
    }
    return sum + (nights <= 7 ? MEDIUM_STAY_NIGHTLY_RATE : LONG_STAY_NIGHTLY_RATE);
  }, 0);
  const total = baseStayCostPerRoom * roomCount + holidaySurcharge;
  elements.bookingRateSummary.textContent = `${stayPeriodSummary}.`;
  elements.bookingTotal.textContent = formatCurrency(total);
  elements.bookingDetails.hidden = false;

  if (!hasCalendarData) {
    elements.bookingStatus.textContent = "Belum dapat mengecek ketersediaan. Muat ulang data lalu coba lagi.";
    elements.bookingStatus.classList.add("unknown");
    return;
  }

  const availability = getStayAvailability(checkInTimestamp, nights, roomCount);
  if (availability === "unknown") {
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Data ketersediaan untuk sebagian tanggal belum tersedia. Hubungi kami untuk konfirmasi.";
    elements.bookingStatus.classList.add("unknown");
    updateCalendarQuickBar({
      visible: true,
      datesText: `${formatBookingDate(checkInValue)} → ${formatBookingDate(checkOutValue)} (${nights} malam · ${roomCount} kamar)`,
      priceText: `Estimasi ${formatCurrency(total)} · Konfirmasi ketersediaan`,
    });
    const message = [
      "Halo Penginapan Hasa, saya ingin menanyakan ketersediaan kamar.",
      `Check-in: ${formatBookingDate(checkInValue)}`,
      `Check-out: ${formatBookingDate(checkOutValue)}`,
      `Jumlah kamar: ${roomCount}`,
      `Lama menginap: ${nights} malam`,
      "Mohon konfirmasi harga dan ketersediaan.",
    ].join("\n");
    setBookingWhatsApp(message, "Tanya ketersediaan via WhatsApp");
    return;
  }
  if (availability === "unavailable") {
    elements.bookingStatus.textContent = "Mohon maaf, kamar sudah penuh.";
    elements.bookingStatus.classList.add("unavailable");
    updateCalendarQuickBar({
      visible: true,
      datesText: `${formatBookingDate(checkInValue)} → ${formatBookingDate(checkOutValue)} (${nights} malam · ${roomCount} kamar)`,
      priceText: "Kamar sudah penuh pada tanggal ini",
      unavailable: true,
    });
    mascotBookingMessage = "Yah, maaf ya kamar sudah penuh di tanggal ini… Coba cek tanggal lain yang bertanda Tersedia di kalender ya!";
    notifyMascot(mascotBookingMessage, { open: !mascotDismissed, mood: "sad" });
    return;
  }

  elements.bookingStatus.textContent = "Kamar tersedia untuk tanggal ini.";
  elements.bookingStatus.classList.add("available");
  updateCalendarQuickBar({
    visible: true,
    datesText: `${formatBookingDate(checkInValue)} → ${formatBookingDate(checkOutValue)} (${nights} malam · ${roomCount} kamar)`,
    priceText: `Tersedia · ${formatCurrency(total)}`,
  });
  mascotBookingMessage = `Kamar tersedia untuk ${roomCount} kamar (${nights} malam), estimasi ${formatCurrency(total)}! Langsung klik tombol Konfirmasi via WhatsApp ya~`;
  notifyMascot(mascotBookingMessage, { open: !mascotDismissed, excited: true, mood: "happy" });
  const message = [
    "Halo Penginapan Hasa, saya ingin memesan kamar.",
    `Check-in: ${formatBookingDate(checkInValue)}`,
    `Check-out: ${formatBookingDate(checkOutValue)}`,
    `Jumlah kamar: ${roomCount}`,
    `Lama menginap: ${nights} malam`,
    `Estimasi total: ${formatCurrency(total)}`,
    "Mohon konfirmasi pemesanan ini.",
  ].join("\n");
  setBookingWhatsApp(message);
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

  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;
  const hasRange = Boolean(checkInValue && checkOutValue && checkOutValue > checkInValue);

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const key = dateKey(date);
    if (key < todayKey) {
      cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
      continue;
    }

    const record = dataByDate.get(key);
    const availableRooms = record ? record.totalCapacity - record.totalOccupied : 0;
    const isAvailable = Boolean(record) && availableRooms > 0;
    const isRangeStart = Boolean(checkInValue && key === checkInValue);
    const isRangeEnd = Boolean(hasRange && key === checkOutValue);
    const isInRange = Boolean(hasRange && key > checkInValue && key < checkOutValue);
    const classes = ["calendar-day"];
    if (key === selectedDateKey && !isRangeStart && !isRangeEnd) classes.push("selected");
    if (isRangeStart) classes.push("is-range-start");
    if (isRangeEnd) classes.push("is-range-end");
    if (isInRange) classes.push("is-in-range");
    if (key === todayKey) classes.push("today");
    if (!record) {
      classes.push("no-data");
    } else {
      classes.push(isAvailable ? "status-available" : "status-full");
    }

    const availabilityLabel = isAvailable ? "Tersedia" : "Penuh";
    const checkoutRooms = record
      ? Object.entries(record.roomsToClean)
        .filter(([, isCheckout]) => isCheckout)
        .map(([room]) => room)
      : [];
    const checkoutCodes = checkoutRooms
      .map((room) => (room === "Almaheera" ? "A" : room === "Deenaya" ? "D" : ""))
      .filter(Boolean);
    const checkoutTitle = checkoutRooms.length > 0
      ? `Check-out: ${checkoutRooms.join(" & ")}`
      : "";
    const rangeTag = isRangeStart
      ? '<span class="day-range-tag">Masuk</span>'
      : (isRangeEnd ? '<span class="day-range-tag">Keluar</span>' : "");
    const checkoutBadge = checkoutCodes.length > 0
      ? `<span class="checkout-code" title="${checkoutTitle}">${checkoutCodes.join("·")}</span>`
      : "";
    const topBadges = (rangeTag || checkoutBadge)
      ? `${rangeTag}${checkoutBadge}`
      : "";
    const summary = record
      ? `<span class="day-summary"><span class="day-badge"><span class="day-badge-dot" aria-hidden="true"></span><span class="day-badge-text">${availabilityLabel}</span></span></span>`
      : '<span class="day-summary"><span class="day-badge"><span class="day-badge-text">Tidak ada data</span></span></span>';
    const label = record
      ? `${fullDateFormatter.format(date)}: ${availabilityLabel}${checkoutTitle ? `, ${checkoutTitle}` : ""}`
      : `${fullDateFormatter.format(date)}: tidak ada data`;

    cells.push(
      `<button class="${classes.join(" ")}" type="button" data-date="${key}" aria-label="${label}" aria-pressed="${isRangeStart || isRangeEnd || key === selectedDateKey}"><span class="day-header"><span class="day-number">${day}</span>${topBadges}</span>${summary}</button>`,
    );
  }

  while (cells.length % 7 !== 0) {
    cells.push('<div class="calendar-day empty" aria-hidden="true"></div>');
  }

  elements.calendarGrid.innerHTML = cells.join("");
  elements.calendarGrid.querySelectorAll("button[data-date]").forEach((button) => {
    button.addEventListener("click", () => {
      const clickedDate = button.dataset.date;
      const record = dataByDate.get(clickedDate);
      if (!record) return;

      const currentCheckIn = elements.bookingCheckIn.value;
      if (calendarSelectionStage === "checkout" && currentCheckIn && clickedDate > currentCheckIn) {
        elements.bookingCheckOut.value = clickedDate;
        calendarSelectionStage = "checkin";
      } else {
        elements.bookingCheckIn.value = clickedDate;
        elements.bookingCheckOut.value = addDaysToDateKey(clickedDate, 1);
        calendarSelectionStage = "checkout";
        updateCheckoutMinimum();
      }

      selectRecord(record);
      renderBookingQuote();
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
  locationMapInstance = map;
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
    if (!response.ok) throw new Error(payload.error || "Data ketersediaan kamar tidak dapat dimuat.");
    if (!Array.isArray(payload.records) || payload.records.length === 0) {
      throw new Error("Belum ada data ketersediaan kamar yang bisa ditampilkan.");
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

function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const deltaLat = toRadians(lat2 - lat1);
  const deltaLon = toRadians(lon2 - lon1);
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(deltaLon / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(distanceKm) {
  if (distanceKm < 1) {
    return `${Math.max(10, Math.round(distanceKm * 1000))} m`;
  }
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(distanceKm)} km`;
}

function checkDistanceFromCurrentLocation() {
  if (!elements.checkDistanceButton) return;
  if (!navigator.geolocation) {
    elements.shareLocationStatus.textContent = "Browser tidak mendukung deteksi lokasi. Langsung klik \"Menuju lokasi sekarang\" untuk membuka rute di Google Maps.";
    elements.shareLocationStatus.hidden = false;
    return;
  }

  const labelSpan = elements.checkDistanceButton.querySelector("span");
  const defaultLabel = labelSpan ? labelSpan.textContent : "Cek jarak dari sini";
  elements.checkDistanceButton.disabled = true;
  if (labelSpan) labelSpan.textContent = "Mendeteksi lokasi…";
  elements.shareLocationStatus.textContent = "Sedang mendeteksi posisimu saat ini…";
  elements.shareLocationStatus.hidden = false;

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const { latitude, longitude } = position.coords;
      const distance = calculateDistanceKm(
        latitude,
        longitude,
        HASA_COORDS.latitude,
        HASA_COORDS.longitude,
      );
      const formattedDistance = formatDistance(distance);
      const directionsUrl = `https://www.google.com/maps/dir/?api=1&origin=${latitude},${longitude}&destination=${HASA_COORDS.latitude},${HASA_COORDS.longitude}&travelmode=driving`;

      if (elements.navigateNowLink) elements.navigateNowLink.href = directionsUrl;

      if (locationMapInstance && typeof L !== "undefined") {
        if (userLocationMarker) locationMapInstance.removeLayer(userLocationMarker);
        if (userRouteLine) locationMapInstance.removeLayer(userRouteLine);

        userLocationMarker = L.marker([latitude, longitude], {
          title: "Lokasi kamu",
          icon: L.divIcon({
            className: "user-location-marker",
            html: '<span class="user-location-dot" aria-label="Lokasi kamu"></span>',
            iconSize: [16, 16],
            iconAnchor: [8, 8],
          }),
        })
          .addTo(locationMapInstance)
          .bindTooltip("Lokasi kamu", {
            permanent: true,
            direction: "top",
            offset: [0, -10],
            className: "location-marker-label",
          });

        userRouteLine = L.polyline(
          [[latitude, longitude], [HASA_COORDS.latitude, HASA_COORDS.longitude]],
          { color: "#c26a46", weight: 3, dashArray: "6 8", opacity: 0.85 },
        ).addTo(locationMapInstance);

        locationMapInstance.fitBounds(
          L.latLngBounds([
            [latitude, longitude],
            [HASA_COORDS.latitude, HASA_COORDS.longitude],
          ]),
          { padding: [36, 36], maxZoom: 16 },
        );
      }

      elements.shareLocationStatus.textContent = `Jarak dari posisimu ke Penginapan Hasa sekitar ${formattedDistance}. Klik "Menuju lokasi sekarang" untuk mulai navigasi rute.`;
      elements.shareLocationStatus.hidden = false;
      notifyMascot(`Jarakmu ke Penginapan Hasa sekitar ${formattedDistance} loh! Langsung klik "Menuju lokasi sekarang" buat ikuti rutenya ya~`, { open: !mascotDismissed, excited: true });
      if (labelSpan) labelSpan.textContent = defaultLabel;
      elements.checkDistanceButton.disabled = false;
    },
    (error) => {
      const denied = error && error.code === error.PERMISSION_DENIED;
      elements.shareLocationStatus.textContent = denied
        ? "Izin lokasi belum diaktifkan. Kamu tetap bisa langsung klik \"Menuju lokasi sekarang\" untuk membuka rute di Google Maps."
        : "Lokasi saat ini belum dapat dideteksi. Langsung klik \"Menuju lokasi sekarang\" untuk membuka rute di Google Maps.";
      elements.shareLocationStatus.hidden = false;
      if (labelSpan) labelSpan.textContent = defaultLabel;
      elements.checkDistanceButton.disabled = false;
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
}

if (elements.checkDistanceButton) {
  elements.checkDistanceButton.addEventListener("click", checkDistanceFromCurrentLocation);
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
function handleCheckInUpdate() {
  calendarSelectionStage = "checkout";
  updateCheckoutMinimum();
  renderBookingQuote();
  renderCalendar();
}
function handleCheckOutUpdate() {
  calendarSelectionStage = "checkin";
  renderBookingQuote();
  renderCalendar();
}
elements.bookingCheckIn.addEventListener("input", handleCheckInUpdate);
elements.bookingCheckIn.addEventListener("change", handleCheckInUpdate);
elements.bookingCheckOut.addEventListener("input", handleCheckOutUpdate);
elements.bookingCheckOut.addEventListener("change", handleCheckOutUpdate);
elements.bookingRoomCount.addEventListener("input", renderBookingQuote);
elements.bookingRoomCount.addEventListener("change", renderBookingQuote);
elements.bookingWhatsApp.addEventListener("click", renderBookingQuote);
if (elements.calendarRoomCount) {
  elements.calendarRoomCount.addEventListener("change", () => {
    elements.bookingRoomCount.value = elements.calendarRoomCount.value;
    renderBookingQuote();
  });
}
if (elements.calendarResetDates) {
  elements.calendarResetDates.addEventListener("click", () => {
    elements.bookingCheckIn.value = "";
    elements.bookingCheckOut.value = "";
    calendarSelectionStage = "checkin";
    updateCheckoutMinimum();
    renderBookingQuote();
    renderCalendar();
  });
}
if (elements.calendarQuickWhatsApp) {
  elements.calendarQuickWhatsApp.addEventListener("click", renderBookingQuote);
}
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

const navLinks = Array.from(document.querySelectorAll(".side-nav .nav-link"));

function setActiveNavByHash(hashValue) {
  const targetHash = hashValue && hashValue.startsWith("#") ? hashValue : `#${hashValue || "kalender"}`;
  const matching = navLinks.find((item) => item.getAttribute("href") === targetHash);
  if (!matching) return false;
  navLinks.forEach((item) => {
    const isCurrent = item === matching;
    item.classList.toggle("active", isCurrent);
    if (isCurrent) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });
  return true;
}

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    setActiveNavByHash(link.getAttribute("href") || "#kalender");
  });
});

function focusSectionFromUrl(behavior = "auto") {
  const rawHash = (window.location.hash || "").trim();
  if (!rawHash || rawHash === "#kalender") return false;
  const target = document.querySelector(rawHash);
  if (!target) return false;
  setActiveNavByHash(rawHash);
  target.scrollIntoView({ behavior, block: "start" });
  return true;
}

window.addEventListener("hashchange", () => {
  focusSectionFromUrl("smooth");
});

function initGalleryCarousel() {
  const track = document.querySelector("#gallery-track");
  const prevButton = document.querySelector("#gallery-prev");
  const nextButton = document.querySelector("#gallery-next");
  const counter = document.querySelector("#gallery-counter");
  const dots = Array.from(document.querySelectorAll(".gallery-dot"));
  const thumbs = Array.from(document.querySelectorAll(".gallery-thumb"));
  if (!track) return;

  const slides = Array.from(track.querySelectorAll(".gallery-slide"));
  const totalSlides = slides.length;
  if (totalSlides === 0) return;

  let activeIndex = 0;
  let scrollFrame = null;

  function updateIndicators(index) {
    activeIndex = Math.max(0, Math.min(totalSlides - 1, index));
    if (counter) counter.textContent = `${activeIndex + 1} / ${totalSlides}`;
    dots.forEach((dot, dotIndex) => {
      const isActive = dotIndex === activeIndex;
      dot.classList.toggle("active", isActive);
      dot.setAttribute("aria-selected", String(isActive));
    });
    thumbs.forEach((thumb, thumbIndex) => {
      const isActive = thumbIndex === activeIndex;
      thumb.classList.toggle("active", isActive);
      thumb.setAttribute("aria-pressed", String(isActive));
    });
  }

  function goToSlide(index, behavior = "smooth") {
    const wrappedIndex = ((index % totalSlides) + totalSlides) % totalSlides;
    const width = track.clientWidth;
    if (width > 0) {
      track.scrollTo({ left: wrappedIndex * width, behavior });
    }
    updateIndicators(wrappedIndex);
  }

  function syncFromScroll() {
    scrollFrame = null;
    const width = track.clientWidth;
    if (width <= 0) return;
    const index = Math.round(track.scrollLeft / width);
    if (index !== activeIndex) updateIndicators(index);
  }

  track.addEventListener("scroll", () => {
    if (scrollFrame !== null) return;
    scrollFrame = window.requestAnimationFrame(syncFromScroll);
  }, { passive: true });

  if (prevButton) prevButton.addEventListener("click", () => goToSlide(activeIndex - 1));
  if (nextButton) nextButton.addEventListener("click", () => goToSlide(activeIndex + 1));

  [...dots, ...thumbs].forEach((control) => {
    control.addEventListener("click", () => {
      const targetIndex = Number(control.dataset.slideTarget);
      if (Number.isInteger(targetIndex)) goToSlide(targetIndex);
    });
  });

  track.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToSlide(activeIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToSlide(activeIndex + 1);
    }
  });

  let pointerDown = false;
  let pointerId = null;
  let dragStartX = 0;
  let dragStartScrollLeft = 0;

  track.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    pointerDown = true;
    pointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartScrollLeft = track.scrollLeft;
    track.classList.add("is-dragging");
    track.setPointerCapture(pointerId);
  });

  track.addEventListener("pointermove", (event) => {
    if (!pointerDown || event.pointerId !== pointerId) return;
    const deltaX = event.clientX - dragStartX;
    track.scrollLeft = dragStartScrollLeft - deltaX;
  });

  function finishMouseDrag(event) {
    if (!pointerDown || event.pointerId !== pointerId) return;
    pointerDown = false;
    track.classList.remove("is-dragging");
    if (track.hasPointerCapture(pointerId)) track.releasePointerCapture(pointerId);
    const deltaX = event.clientX - dragStartX;
    const threshold = Math.min(80, track.clientWidth * 0.18);
    if (Math.abs(deltaX) > threshold) {
      goToSlide(deltaX < 0 ? activeIndex + 1 : activeIndex - 1);
    } else {
      goToSlide(activeIndex);
    }
  }

  track.addEventListener("pointerup", finishMouseDrag);
  track.addEventListener("pointercancel", finishMouseDrag);

  window.addEventListener("resize", () => {
    const width = track.clientWidth;
    if (width > 0) track.scrollTo({ left: activeIndex * width, behavior: "auto" });
  });

  updateIndicators(0);
}

initGalleryCarousel();

function setMascotOpen(isOpen) {
  if (!mascotElements.widget || !mascotElements.toggle) return;
  mascotElements.widget.classList.toggle("is-open", isOpen);
  mascotElements.toggle.setAttribute("aria-expanded", String(isOpen));
}

function setMascotMood(mood = "happy") {
  if (!mascotElements.widget) return;
  mascotElements.widget.classList.toggle("is-sad", mood === "sad");
}

function notifyMascot(text, { open = false, excited = false, mood = null } = {}) {
  if (!mascotElements.widget || !mascotElements.message) return;
  mascotElements.message.textContent = text;
  if (mood) setMascotMood(mood);
  if (open) setMascotOpen(true);
  if (excited) {
    mascotElements.widget.classList.remove("is-excited");
    void mascotElements.widget.offsetWidth;
    mascotElements.widget.classList.add("is-excited");
    if (mascotCelebrateTimer) window.clearTimeout(mascotCelebrateTimer);
    mascotCelebrateTimer = window.setTimeout(() => {
      mascotElements.widget.classList.remove("is-excited");
    }, 620);
  }
}

function initMascotAssistant() {
  if (!mascotElements.widget || !mascotElements.toggle) return;

  const sectionMessages = {
    kalender: () => (
      mascotBookingMessage
      || "Hai! Aku Haifa~ Ketuk tanggal check-in & check-out langsung di kalender atas untuk cek harga ya!"
    ),
    "cek-harga": () => (
      mascotBookingMessage
      || "Pilih tanggal check-in dan check-out di sini atau langsung ketuk kalender di atas ya!"
    ),
    lokasi: () => (
      "Ini Penginapan Hasa, dekat Singkawang Grand Mall loh — tengah kota banget! Langsung klik Menuju lokasi sekarang ya~"
    ),
    galeri: () => (
      "Ini foto kamar tidur, tampak depan, dan kamar mandinya! Geser ke kiri atau kanan untuk lihat semuanya ya~"
    ),
  };

  let activeSectionId = "kalender";

  mascotElements.toggle.addEventListener("click", () => {
    const willOpen = !mascotElements.widget.classList.contains("is-open");
    mascotDismissed = !willOpen;
    if (willOpen) {
      const getText = sectionMessages[activeSectionId] || sectionMessages["cek-harga"];
      notifyMascot(getText(), { open: true, excited: true });
    } else {
      setMascotOpen(false);
    }
  });

  if (mascotElements.close) {
    mascotElements.close.addEventListener("click", () => {
      mascotDismissed = true;
      setMascotOpen(false);
    });
  }

  if (typeof IntersectionObserver !== "undefined") {
    const observedSections = Object.keys(sectionMessages)
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible.length === 0) return;

        const topSectionId = visible[0].target.id;
        if (topSectionId === activeSectionId) return;
        activeSectionId = topSectionId;

        if (!mascotDismissed) {
          const getText = sectionMessages[topSectionId];
          if (getText) notifyMascot(getText(), { open: true });
        }
      },
      { threshold: [0.35, 0.6], rootMargin: "-10% 0px -25% 0px" },
    );

    observedSections.forEach((section) => observer.observe(section));
  }
}

initMascotAssistant();

function initWelcomeModal() {
  const modal = document.querySelector("#welcome-modal");
  const avatarContainer = document.querySelector("#welcome-modal-avatar");
  const okButton = document.querySelector("#welcome-modal-ok");
  if (!modal) return;

  const initialHash = (window.location.hash || "").trim();
  if (initialHash && initialHash !== "#kalender" && document.querySelector(initialHash)) {
    return;
  }

  const STORAGE_KEY = "hasa_haifa_intro_seen";
  let alreadySeen = false;
  try {
    alreadySeen = window.sessionStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    alreadySeen = false;
  }
  if (alreadySeen) return;

  const sourceSvg = document.querySelector("#mascot-toggle .mascot-svg");
  if (avatarContainer && sourceSvg) {
    const clone = sourceSvg.cloneNode(true);
    clone.querySelectorAll("[id]").forEach((node) => {
      const oldId = node.getAttribute("id");
      const newId = `welcome_${oldId}`;
      node.setAttribute("id", newId);
      clone.querySelectorAll(`[fill="url(#${oldId})"]`).forEach((ref) => {
        ref.setAttribute("fill", `url(#${newId})`);
      });
    });
    avatarContainer.appendChild(clone);
  }

  function closeWelcomeModal() {
    modal.hidden = true;
    document.body.style.overflow = "";
    try {
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Abaikan jika sessionStorage tidak tersedia
    }
  }

  modal.querySelectorAll("[data-welcome-close]").forEach((el) => {
    el.addEventListener("click", closeWelcomeModal);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) {
      closeWelcomeModal();
    }
  });

  modal.hidden = false;
  document.body.style.overflow = "hidden";
  if (okButton) okButton.focus();
}

initWelcomeModal();

if (focusSectionFromUrl("auto")) {
  window.addEventListener("load", () => {
    window.setTimeout(() => focusSectionFromUrl("auto"), 120);
  });
}

loadData();
startAutoRefresh();
