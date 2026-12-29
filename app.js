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
  roomCountOptions: Array.from(document.querySelectorAll("#room-count-options [data-room-count]")),
  bookingRoomField: document.querySelector("#booking-room-field"),
  roomGuideTooltip: document.querySelector("#room-guide-tooltip"),
  bookingResult: document.querySelector(".booking-result"),
  bookingStatus: document.querySelector("#booking-status"),
  bookingDetails: document.querySelector("#booking-details"),
  bookingRateSummary: document.querySelector("#booking-rate-summary"),
  bookingTotal: document.querySelector("#booking-total"),
  bookingTotalLabel: document.querySelector("#booking-total-label"),
  bookingWhatsApp: document.querySelector("#booking-whatsapp"),
  waGuideTooltip: document.querySelector("#wa-guide-tooltip"),
  bookingSwitchOneRoom: document.querySelector("#booking-switch-one-room"),
  bookingPickOtherDate: document.querySelector("#booking-pick-other-date"),
  calendarSection: document.querySelector("#kalender"),
  calendarFrame: document.querySelector(".calendar-frame"),
  calendarGuideTooltip: document.querySelector("#calendar-guide-tooltip"),
  calendarGuideText: document.querySelector("#calendar-guide-text"),
  calendarGuidePicked: document.querySelector("#calendar-guide-picked"),
  calendarGuidePickerLabel: document.querySelector("#calendar-guide-picker-label"),
  calendarGuideDateInput: document.querySelector("#calendar-guide-date-input"),
  previousMonthButton: document.querySelector("#previous-month"),
  calendarHelp: document.querySelector("#calendar-help"),
  calendarResetDates: document.querySelector("#calendar-reset-dates"),
  locationMap: document.querySelector("#location-map"),
  locationLink: document.querySelector("#location-link"),
  shareLocationButton: document.querySelector("#share-location-button"),
  shareLocationStatus: document.querySelector("#share-location-status"),
  copyGalleryWaButton: document.querySelector("#copy-gallery-wa-button"),
  copyGalleryWaStatus: document.querySelector("#copy-gallery-wa-status"),
};
const mascotElements = {
  widget: document.querySelector("#mascot-widget"),
  bubble: document.querySelector("#mascot-bubble"),
  message: document.querySelector("#mascot-message"),
  quickActions: document.querySelector("#mascot-quick-actions"),
  pickOtherDate: document.querySelector("#mascot-pick-other-date"),
  toggle: document.querySelector("#mascot-toggle"),
  close: document.querySelector("#mascot-close"),
};
let mascotCelebrateTimer = null;
let mascotAutoHideTimer = null;
let calendarSpotlightTimer = null;
let waGuideActive = false;
let waGuideFocusTimer = null;
let roomSelectTouched = false;
let roomBlurTimer = null;
let mascotDismissed = true;
let mascotBookingMessage = "";
const MASCOT_INTRO_AUTO_HIDE_MS = 2000;

let records = [];
let selectedDateKey = "";
let visibleMonth = new Date();
let hasCalendarData = false;
let hasFocusedInitialHash = false;
let calendarSelectionStage = "checkin";
let lastCalendarGuideMode = "";
let roomGuideActive = false;
let roomGuideFocusTimer = null;
const AUTO_REFRESH_INTERVAL_MS = 30000;
const DAY_MS = 86400000;
const WHATSAPP_NUMBER = "628980398712";
const HOLIDAY_SURCHARGE = 100000;
const SPECIAL_NIGHTLY_RATES = new Map([
  ["2026-12-31", 230000], // Malam Tahun Baru 2027
  ["2027-02-19", 250000], // Sehari sebelum Cap Go Meh 2027 (Jumat, 19 Februari 2027)
  ["2027-02-20", 180000], // Hari Cap Go Meh 2027 (Sabtu, 20 Februari 2027)
]);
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
}

function updateCalendarGuideTooltip({
  isUnavailable = false,
  availableRoomCount = 0,
  requestedRoomCount = 1,
} = {}) {
  if (!elements.calendarGuideTooltip || !elements.calendarGuideText) return;
  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;

  let nextMode = "checkin";
  if (isUnavailable) {
    nextMode = "unavailable";
  } else if (calendarSelectionStage === "checkout" && checkInValue) {
    nextMode = "checkout";
  } else if (checkInValue && checkOutValue && checkOutValue > checkInValue) {
    nextMode = "hidden";
  }

  if (nextMode === "hidden") {
    elements.calendarGuideTooltip.hidden = true;
    elements.calendarGuideTooltip.classList.remove("is-step-checkin", "is-step-checkout", "is-unavailable");
    lastCalendarGuideMode = "hidden";
    return;
  }

  const changed = nextMode !== lastCalendarGuideMode;
  elements.calendarGuideTooltip.hidden = false;
  elements.calendarGuideTooltip.classList.toggle("is-step-checkin", nextMode === "checkin");
  elements.calendarGuideTooltip.classList.toggle("is-step-checkout", nextMode === "checkout");
  elements.calendarGuideTooltip.classList.toggle("is-unavailable", nextMode === "unavailable");

  if (nextMode === "unavailable") {
    if (requestedRoomCount > 1 && availableRoomCount === 1) {
      elements.calendarGuideText.innerHTML = `<strong>Haifa:</strong> Maaf ya, tanggal ini tidak tersedia <em>${requestedRoomCount} kamar</em> — hanya bisa <em>1 kamar</em>. Pilih 1 kamar saja atau ganti tanggal lain ya 👇`;
    } else {
      elements.calendarGuideText.innerHTML = "<strong>Haifa:</strong> Mohon maaf, <em>kamar tidak tersedia</em> di tanggal ini. Pilih tanggal lain ya 👇";
    }
    if (elements.calendarGuidePicked) {
      elements.calendarGuidePicked.hidden = true;
    }
    if (elements.calendarGuidePickerLabel) {
      elements.calendarGuidePickerLabel.textContent = "Tgl masuk";
    }
    if (elements.calendarGuideDateInput) {
      elements.calendarGuideDateInput.min = dateKey(new Date());
      elements.calendarGuideDateInput.value = "";
    }
  } else if (nextMode === "checkout") {
    elements.calendarGuideText.innerHTML = "<strong>Haifa:</strong> Sekarang pilih <em>tanggal keluar</em> di kalender ya 👇";
    if (elements.calendarGuidePicked) {
      elements.calendarGuidePicked.textContent = `Masuk: ${formatBookingDate(checkInValue)}`;
      elements.calendarGuidePicked.hidden = false;
    }
    if (elements.calendarGuidePickerLabel) {
      elements.calendarGuidePickerLabel.textContent = "Tgl keluar";
    }
    if (elements.calendarGuideDateInput) {
      elements.calendarGuideDateInput.min = addDaysToDateKey(checkInValue, 1);
      elements.calendarGuideDateInput.value = "";
    }
  } else {
    elements.calendarGuideText.innerHTML = "<strong>Haifa:</strong> Pilih <em>tanggal masuk</em> di kalender di bawah ya 👇";
    if (elements.calendarGuidePicked) {
      elements.calendarGuidePicked.hidden = true;
    }
    if (elements.calendarGuidePickerLabel) {
      elements.calendarGuidePickerLabel.textContent = "Tgl masuk";
    }
    if (elements.calendarGuideDateInput) {
      elements.calendarGuideDateInput.min = dateKey(new Date());
      elements.calendarGuideDateInput.value = checkInValue || "";
    }
  }

  if (changed) {
    elements.calendarGuideTooltip.style.animation = "none";
    void elements.calendarGuideTooltip.offsetWidth;
    elements.calendarGuideTooltip.style.animation = "";
    lastCalendarGuideMode = nextMode;
  }
}

function updateCalendarHelpText() {
  updateCalendarGuideTooltip();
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

function getStayAvailabilityInfo(checkInTimestamp, nights, roomCount) {
  const dataByDate = getRecordMap();
  let availableForEntireStay = null;

  for (let night = 0; night < nights; night += 1) {
    const dateKey = dateKeyFromTimestamp(checkInTimestamp + night * DAY_MS);
    const record = dataByDate.get(dateKey);
    if (!record) return { status: "unknown", availableRoomCount: 0 };

    const availableRooms = Object.entries(record.rooms)
      .filter(([, occupied]) => !occupied)
      .map(([room]) => room);
    availableForEntireStay = availableForEntireStay === null
      ? availableRooms
      : availableForEntireStay.filter((room) => availableRooms.includes(room));
  }

  const availableRoomCount = availableForEntireStay ? availableForEntireStay.length : 0;
  return {
    status: availableRoomCount >= roomCount ? "available" : "unavailable",
    availableRoomCount,
  };
}

function updateRoomAttention(active) {
  if (elements.bookingRoomField) {
    elements.bookingRoomField.classList.toggle("is-room-attention", Boolean(active));
  }
}

function setRoomGuideTooltip(visible) {
  if (!elements.roomGuideTooltip) return;
  elements.roomGuideTooltip.hidden = !visible;
}

function guideUserToRoomCount({ scroll = true } = {}) {
  roomGuideActive = true;
  setRoomGuideTooltip(true);
  if (!scroll || !elements.bookingRoomField) return;

  if (roomGuideFocusTimer) window.clearTimeout(roomGuideFocusTimer);
  elements.bookingRoomField.scrollIntoView({ behavior: "smooth", block: "center" });
  roomGuideFocusTimer = window.setTimeout(() => {
    const activeRoomButton = elements.roomCountOptions.find((btn) => btn.classList.contains("is-active"))
      || elements.roomCountOptions[0]
      || elements.bookingRoomCount;
    if (activeRoomButton && typeof activeRoomButton.focus === "function") {
      try {
        activeRoomButton.focus({ preventScroll: true });
      } catch {
        activeRoomButton.focus();
      }
    }
  }, 360);
}

function dismissRoomGuide() {
  roomGuideActive = false;
  roomSelectTouched = false;
  setRoomGuideTooltip(false);
}

function setWhatsAppGuide(visible) {
  waGuideActive = Boolean(visible);
  if (elements.waGuideTooltip) {
    elements.waGuideTooltip.hidden = !waGuideActive;
  }
  if (elements.bookingWhatsApp) {
    elements.bookingWhatsApp.classList.toggle("is-wa-attention", waGuideActive);
  }
}

function guideUserToWhatsApp() {
  if (!elements.bookingWhatsApp || elements.bookingWhatsApp.hidden) {
    setWhatsAppGuide(false);
    return;
  }
  setWhatsAppGuide(true);
  if (waGuideFocusTimer) window.clearTimeout(waGuideFocusTimer);
  elements.bookingWhatsApp.scrollIntoView({ behavior: "smooth", block: "center" });
  waGuideFocusTimer = window.setTimeout(() => {
    if (elements.bookingWhatsApp && typeof elements.bookingWhatsApp.focus === "function") {
      try {
        elements.bookingWhatsApp.focus({ preventScroll: true });
      } catch {
        elements.bookingWhatsApp.focus();
      }
    }
  }, 360);
}

function setPickOtherDateVisible(visible) {
  if (elements.bookingPickOtherDate) {
    elements.bookingPickOtherDate.hidden = !visible;
  }
  if (mascotElements.pickOtherDate) {
    mascotElements.pickOtherDate.hidden = !visible;
  }
  if (mascotElements.quickActions) {
    mascotElements.quickActions.hidden = Boolean(visible);
  }
}

function spotlightCalendarFrame() {
  if (!elements.calendarFrame) return;
  elements.calendarFrame.classList.remove("is-date-spotlight");
  void elements.calendarFrame.offsetWidth;
  elements.calendarFrame.classList.add("is-date-spotlight");
  if (calendarSpotlightTimer) window.clearTimeout(calendarSpotlightTimer);
  calendarSpotlightTimer = window.setTimeout(() => {
    if (elements.calendarFrame) elements.calendarFrame.classList.remove("is-date-spotlight");
  }, 1450);
}

function navigateFromHaifa(targetHash) {
  const cleanHash = String(targetHash || "#kalender").trim();
  const section = document.querySelector(cleanHash);
  if (!section) return;
  cancelMascotAutoHide();
  mascotDismissed = true;
  setMascotOpen(false);
  setActiveNavByHash(cleanHash);
  section.scrollIntoView({ behavior: "smooth", block: "start" });

  if (cleanHash === "#kalender") {
    spotlightCalendarFrame();
    notifyMascot(
      "Yuk, ketuk tanggal masuk & tanggal keluar langsung di kalender untuk cek harga ya~",
      { open: false, excited: true, mood: "happy" },
    );
  } else if (cleanHash === "#lokasi") {
    notifyMascot(
      "Ini lokasi Penginapan Hasa di Singkawang, dekat Singkawang Grand Mall! Bisa langsung klik Menuju lokasi sekarang ya~",
      { open: false, excited: true, mood: "happy" },
    );
  } else if (cleanHash === "#galeri") {
    notifyMascot(
      "Ini galeri foto kamar tidur, tampak depan, dan kamar mandinya! Geser ke kiri/kanan untuk lihat semua foto ya~",
      { open: false, excited: true, mood: "happy" },
    );
  }
}

function jumpToCalendarForOtherDate() {
  elements.bookingCheckIn.value = "";
  elements.bookingCheckOut.value = "";
  calendarSelectionStage = "checkin";
  dismissRoomGuide();
  setWhatsAppGuide(false);
  cancelMascotAutoHide();
  mascotDismissed = true;
  setMascotOpen(false);
  updateCheckoutMinimum();
  renderBookingQuote();
  renderCalendar();

  mascotBookingMessage = "Yuk, ketuk tanggal lain yang bertanda Tersedia di kalender ya~";
  notifyMascot(mascotBookingMessage, { open: false, excited: true, mood: "happy" });

  if (elements.calendarSection) {
    elements.calendarSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  spotlightCalendarFrame();
}

function renderBookingQuote() {
  updateBookingDatePreviews();
  updateCalendarHelpText();
  updateRoomAttention(false);
  setPickOtherDateVisible(false);
  setWhatsAppGuide(false);
  elements.bookingWhatsApp.hidden = true;
  if (elements.bookingSwitchOneRoom) {
    elements.bookingSwitchOneRoom.hidden = true;
  }
  elements.bookingDetails.hidden = true;
  elements.bookingStatus.className = "booking-status";
  if (elements.bookingResult) {
    elements.bookingResult.classList.remove("is-unavailable");
  }

  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;
  if (elements.calendarResetDates) {
    elements.calendarResetDates.hidden = !checkInValue && !checkOutValue;
  }
  if (!checkInValue || !checkOutValue) {
    dismissRoomGuide();
    mascotBookingMessage = "";
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Ketuk tanggal di kalender atau masukkan tanggal untuk melihat harga dan ketersediaan.";
    return;
  }

  const checkInTimestamp = parseDateKey(checkInValue);
  const checkOutTimestamp = parseDateKey(checkOutValue);
  if (checkInTimestamp === null || checkOutTimestamp === null || checkOutTimestamp <= checkInTimestamp) {
    dismissRoomGuide();
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Tanggal check-out harus setelah tanggal check-in.";
    elements.bookingStatus.classList.add("unavailable");
    if (elements.bookingResult) {
      elements.bookingResult.classList.add("is-unavailable");
    }
    return;
  }

  const nights = (checkOutTimestamp - checkInTimestamp) / DAY_MS;
  updateRoomAttention(true);
  setRoomGuideTooltip(roomGuideActive);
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
    mascotBookingMessage = `Untuk menginap ${nights} malam pakai tarif bulanan ya, langsung klik tombol WhatsApp di bawah!`;
    notifyMascot(mascotBookingMessage, { open: !mascotDismissed, mood: "happy" });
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

  elements.bookingTotalLabel.textContent = `Total harga (${roomCount} kamar · ${nights} malam)`;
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
    if (SPECIAL_NIGHTLY_RATES.has(nightDateKey)) {
      return sum + SPECIAL_NIGHTLY_RATES.get(nightDateKey);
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

  const availabilityInfo = getStayAvailabilityInfo(checkInTimestamp, nights, roomCount);
  const availability = availabilityInfo.status;
  if (availability === "unknown") {
    setMascotMood("happy");
    elements.bookingStatus.textContent = "Data ketersediaan untuk sebagian tanggal belum tersedia. Hubungi kami untuk konfirmasi.";
    elements.bookingStatus.classList.add("unknown");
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
    dismissRoomGuide();
    cancelMascotAutoHide();
    setPickOtherDateVisible(true);
    const onlyOneRoomAvailable = roomCount > 1 && availabilityInfo.availableRoomCount === 1;
    const oneRoomTotal = baseStayCostPerRoom + holidaySurcharge;
    updateCalendarGuideTooltip({
      isUnavailable: true,
      availableRoomCount: availabilityInfo.availableRoomCount,
      requestedRoomCount: roomCount,
    });
    if (onlyOneRoomAvailable) {
      elements.bookingStatus.textContent = `Mohon maaf, untuk tanggal ini tidak tersedia ${roomCount} kamar — hanya tersedia 1 kamar.`;
      elements.bookingRateSummary.textContent = `${stayPeriodSummary} · Hanya tersedia 1 kamar (${formatCurrency(oneRoomTotal)}).`;
      if (elements.bookingSwitchOneRoom) {
        const btnLabel = elements.bookingSwitchOneRoom.querySelector("span");
        if (btnLabel) btnLabel.textContent = `Pesan 1 kamar saja (${formatCurrency(oneRoomTotal)})`;
        elements.bookingSwitchOneRoom.hidden = false;
      }
      mascotBookingMessage = `Maaf ya, untuk tanggal ini tidak tersedia ${roomCount} kamar — hanya bisa 1 kamar (${formatCurrency(oneRoomTotal)}). Kamu bisa ketuk Pesan 1 kamar saja atau Pilih tanggal lain ya!`;
    } else {
      elements.bookingStatus.textContent = "Mohon maaf, kamar sudah penuh.";
      mascotBookingMessage = "Yah, maaf ya kamar sudah penuh di tanggal ini… Klik tombol Pilih tanggal lain untuk langsung ke kalender ya!";
    }
    elements.bookingStatus.classList.add("unavailable");
    if (elements.bookingResult) {
      elements.bookingResult.classList.add("is-unavailable");
    }
    notifyMascot(mascotBookingMessage, { open: true, mood: "sad" });
    return;
  }

  elements.bookingStatus.textContent = "Kamar tersedia untuk tanggal ini.";
  elements.bookingStatus.classList.add("available");
  if (roomGuideActive) {
    mascotBookingMessage = `Tanggal masuk & keluar sudah pas (${nights} malam)! Sekarang pilih jumlah kamar di kotak yang Haifa tunjuk ya~`;
  } else if (calendarSelectionStage === "checkout") {
    mascotBookingMessage = `Check-in dipilih! Ketuk tanggal check-out di kalender, atau langsung pilih jumlah kamar di bawah untuk 1 malam (${formatCurrency(total)}) ya~`;
  } else {
    mascotBookingMessage = `Kamar tersedia untuk ${roomCount} kamar (${nights} malam), total ${formatCurrency(total)}! Langsung klik tombol Konfirmasi via WhatsApp ya~`;
  }
  notifyMascot(mascotBookingMessage, { open: !mascotDismissed, excited: true, mood: "happy" });
  const message = [
    "Halo Penginapan Hasa, saya ingin memesan kamar.",
    `Check-in: ${formatBookingDate(checkInValue)}`,
    `Check-out: ${formatBookingDate(checkOutValue)}`,
    `Jumlah kamar: ${roomCount}`,
    `Lama menginap: ${nights} malam`,
    `Total harga: ${formatCurrency(total)}`,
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
  const now = new Date();
  const minMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  if (visibleMonth < minMonthStart) {
    visibleMonth = minMonthStart;
  }
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  if (elements.previousMonthButton) {
    elements.previousMonthButton.disabled = (
      year < now.getFullYear()
      || (year === now.getFullYear() && month <= now.getMonth())
    );
  }
  const firstDayOffset = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = dateKey(now);
  const dataByDate = getRecordMap();
  const cells = [];

  elements.monthLabel.textContent = monthFormatter.format(visibleMonth);

  for (let index = 0; index < firstDayOffset; index += 1) {
    cells.push({ isEmpty: true, html: '<div class="calendar-day empty" aria-hidden="true"></div>' });
  }

  const checkInValue = elements.bookingCheckIn.value;
  const checkOutValue = elements.bookingCheckOut.value;
  const hasRange = Boolean(checkInValue && checkOutValue && checkOutValue > checkInValue);

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const key = dateKey(date);
    if (key < todayKey) {
      cells.push({ isEmpty: true, html: '<div class="calendar-day empty" aria-hidden="true"></div>' });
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

    cells.push({
      isEmpty: false,
      html: `<button class="${classes.join(" ")}" type="button" data-date="${key}" aria-label="${label}" aria-pressed="${isRangeStart || isRangeEnd || key === selectedDateKey}"><span class="day-header"><span class="day-number">${day}</span>${topBadges}</span>${summary}</button>`,
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push({ isEmpty: true, html: '<div class="calendar-day empty" aria-hidden="true"></div>' });
  }

  const visibleCellsHtml = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    if (week.some((cell) => !cell.isEmpty)) {
      week.forEach((cell) => visibleCellsHtml.push(cell.html));
    }
  }

  elements.calendarGrid.innerHTML = visibleCellsHtml.length > 0
    ? visibleCellsHtml.join("")
    : '<div class="calendar-empty-month">Semua tanggal pada bulan ini sudah berlalu.</div>';
  elements.calendarGrid.querySelectorAll("button[data-date]").forEach((button) => {
    button.addEventListener("click", () => {
      const clickedDate = button.dataset.date;
      const record = dataByDate.get(clickedDate);
      if (!record) return;

      const currentCheckIn = elements.bookingCheckIn.value;
      let completedDateRange = false;
      if (calendarSelectionStage === "checkout" && currentCheckIn && clickedDate > currentCheckIn) {
        elements.bookingCheckOut.value = clickedDate;
        calendarSelectionStage = "checkin";
        completedDateRange = true;
      } else {
        elements.bookingCheckIn.value = clickedDate;
        elements.bookingCheckOut.value = addDaysToDateKey(clickedDate, 1);
        calendarSelectionStage = "checkout";
        roomGuideActive = false;
        setRoomGuideTooltip(false);
        updateCheckoutMinimum();
      }

      if (completedDateRange) {
        roomGuideActive = true;
      }
      selectRecord(record);
      renderBookingQuote();
      if (completedDateRange && roomGuideActive) {
        guideUserToRoomCount({ scroll: true });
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
    if (!hasFocusedInitialHash) {
      hasFocusedInitialHash = true;
      focusSectionFromUrl("auto");
    }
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

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!ok) throw new Error("Clipboard tidak tersedia.");
}

async function shareGalleryPhotos() {
  const isHttp = window.location.protocol === "http:" || window.location.protocol === "https:";
  const basePath = `${window.location.origin}${window.location.pathname}`;
  const galleryDirectUrl = isHttp
    ? `${basePath.replace(/\/index\.html$/i, "/")}#galeri`
    : "https://kalenderhasa.vercel.app/#galeri";

  const shareText = "Foto kamar & fasilitas Penginapan Hasa Singkawang (kamar AC, parkir luas, kamar mandi dalam bersih, dekat Singkawang Grand Mall) bisa langsung dilihat di sini ya:";
  const waShareText = `${shareText}\n${galleryDirectUrl}`;
  const shareData = {
    title: "Foto Kamar & Fasilitas Penginapan Hasa",
    text: shareText,
    url: galleryDirectUrl,
  };

  if (elements.copyGalleryWaButton) {
    elements.copyGalleryWaButton.disabled = true;
  }

  try {
    if (typeof navigator.share === "function") {
      await navigator.share(shareData);
      if (elements.copyGalleryWaStatus) {
        elements.copyGalleryWaStatus.textContent = "Foto kamar & fasilitas berhasil dibagikan.";
      }
    } else {
      const waUrl = `https://wa.me/?text=${encodeURIComponent(waShareText)}`;
      const opened = window.open(waUrl, "_blank", "noopener,noreferrer");
      if (opened) {
        if (elements.copyGalleryWaStatus) {
          elements.copyGalleryWaStatus.textContent = "WhatsApp dibuka — silakan pilih kontak tujuan untuk membagikan foto kamar.";
        }
      } else {
        await copyTextToClipboard(waShareText);
        if (elements.copyGalleryWaStatus) {
          elements.copyGalleryWaStatus.textContent = "Tautan foto kamar & fasilitas berhasil disalin.";
        }
      }
    }
  } catch (error) {
    if (error && error.name === "AbortError") {
      if (elements.copyGalleryWaStatus) {
        elements.copyGalleryWaStatus.textContent = "Berbagi foto dibatalkan.";
      }
    } else {
      console.error("Gagal membagikan foto galeri:", error);
      const opened = window.open(`https://wa.me/?text=${encodeURIComponent(waShareText)}`, "_blank", "noopener,noreferrer");
      if (elements.copyGalleryWaStatus) {
        elements.copyGalleryWaStatus.textContent = opened
          ? "WhatsApp dibuka — silakan pilih kontak tujuan untuk membagikan foto kamar."
          : `Gagal membagikan otomatis. Tautan foto: ${galleryDirectUrl}`;
      }
    }
  } finally {
    if (elements.copyGalleryWaStatus) {
      elements.copyGalleryWaStatus.hidden = false;
    }
    if (elements.copyGalleryWaButton) {
      elements.copyGalleryWaButton.disabled = false;
    }
  }
}

if (elements.copyGalleryWaButton) {
  elements.copyGalleryWaButton.addEventListener("click", shareGalleryPhotos);
}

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
  dismissRoomGuide();
  updateCheckoutMinimum();
  renderBookingQuote();
  renderCalendar();
}
function handleCheckOutUpdate() {
  calendarSelectionStage = "checkin";
  const hasBothDates = Boolean(
    elements.bookingCheckIn.value
    && elements.bookingCheckOut.value
    && elements.bookingCheckOut.value > elements.bookingCheckIn.value,
  );
  roomGuideActive = hasBothDates;
  renderBookingQuote();
  renderCalendar();
  if (hasBothDates && roomGuideActive) {
    guideUserToRoomCount({ scroll: true });
  }
}
function syncRoomCountButtons() {
  const current = String(elements.bookingRoomCount ? elements.bookingRoomCount.value : "1");
  elements.roomCountOptions.forEach((btn) => {
    const isActive = btn.getAttribute("data-room-count") === current;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

function handleRoomCountUpdate() {
  if (roomBlurTimer) window.clearTimeout(roomBlurTimer);
  syncRoomCountButtons();
  dismissRoomGuide();
  renderBookingQuote();
  if (!elements.bookingWhatsApp.hidden) {
    guideUserToWhatsApp();
  }
}

elements.roomCountOptions.forEach((btn) => {
  btn.addEventListener("click", () => {
    const chosenValue = String(btn.getAttribute("data-room-count") || "1");
    if (elements.bookingRoomCount) {
      elements.bookingRoomCount.value = chosenValue;
    }
    handleRoomCountUpdate();
  });
});

elements.bookingCheckIn.addEventListener("input", handleCheckInUpdate);
elements.bookingCheckIn.addEventListener("change", handleCheckInUpdate);
elements.bookingCheckOut.addEventListener("input", handleCheckOutUpdate);
elements.bookingCheckOut.addEventListener("change", handleCheckOutUpdate);
if (elements.calendarGuideDateInput) {
  elements.calendarGuideDateInput.addEventListener("change", () => {
    const picked = String(elements.calendarGuideDateInput.value || "").trim();
    if (!picked) return;
    if (lastCalendarGuideMode === "checkout" && calendarSelectionStage === "checkout" && elements.bookingCheckIn.value) {
      if (picked > elements.bookingCheckIn.value) {
        elements.bookingCheckOut.value = picked;
        handleCheckOutUpdate();
      }
    } else {
      elements.bookingCheckIn.value = picked;
      elements.bookingCheckOut.value = addDaysToDateKey(picked, 1);
      const pickedDate = new Date(`${picked}T12:00:00`);
      if (!Number.isNaN(pickedDate.getTime())) {
        visibleMonth = new Date(pickedDate.getFullYear(), pickedDate.getMonth(), 1);
      }
      handleCheckInUpdate();
    }
  });
}
elements.bookingRoomCount.addEventListener("input", handleRoomCountUpdate);
elements.bookingRoomCount.addEventListener("change", handleRoomCountUpdate);
if (elements.roomGuideTooltip) {
  elements.roomGuideTooltip.addEventListener("click", (event) => {
    event.preventDefault();
    const activeBtn = elements.roomCountOptions.find((btn) => btn.classList.contains("is-active"))
      || elements.roomCountOptions[0];
    if (activeBtn) activeBtn.focus();
  });
}
syncRoomCountButtons();
elements.bookingWhatsApp.addEventListener("click", () => {
  dismissRoomGuide();
  setWhatsAppGuide(false);
});
if (elements.bookingSwitchOneRoom) {
  elements.bookingSwitchOneRoom.addEventListener("click", () => {
    elements.bookingRoomCount.value = "1";
    syncRoomCountButtons();
    dismissRoomGuide();
    renderBookingQuote();
    renderCalendar();
    guideUserToWhatsApp();
  });
}
if (elements.bookingPickOtherDate) {
  elements.bookingPickOtherDate.addEventListener("click", jumpToCalendarForOtherDate);
}
if (mascotElements.pickOtherDate) {
  mascotElements.pickOtherDate.addEventListener("click", jumpToCalendarForOtherDate);
}
if (elements.calendarResetDates) {
  elements.calendarResetDates.addEventListener("click", () => {
    elements.bookingCheckIn.value = "";
    elements.bookingCheckOut.value = "";
    calendarSelectionStage = "checkin";
    dismissRoomGuide();
    setWhatsAppGuide(false);
    updateCheckoutMinimum();
    renderBookingQuote();
    renderCalendar();
  });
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

const navLinks = Array.from(document.querySelectorAll(".side-nav .nav-link, .mobile-quick-nav .nav-link"));

function setActiveNavByHash(hashValue) {
  const normalizedHash = hashValue === "#cek-harga"
    ? "#kalender"
    : (hashValue && hashValue.startsWith("#") ? hashValue : `#${hashValue || "kalender"}`);
  const hasMatch = navLinks.some((item) => item.getAttribute("href") === normalizedHash);
  if (!hasMatch) return false;
  navLinks.forEach((item) => {
    const isCurrent = item.getAttribute("href") === normalizedHash;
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

function cancelMascotAutoHide() {
  if (mascotAutoHideTimer) {
    window.clearTimeout(mascotAutoHideTimer);
    mascotAutoHideTimer = null;
  }
}

function showMascotIntroBriefly(durationMs = MASCOT_INTRO_AUTO_HIDE_MS) {
  if (!mascotElements.widget || !mascotElements.toggle) return;
  cancelMascotAutoHide();
  mascotDismissed = true;
  setMascotOpen(true);
  mascotAutoHideTimer = window.setTimeout(() => {
    mascotAutoHideTimer = null;
    mascotDismissed = true;
    setMascotOpen(false);
  }, durationMs);
}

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
      || "Hai! Aku Haifa~ Mau booking kamar, cek lokasi, atau cek foto kamar dulu?"
    ),
    lokasi: () => (
      "Ini Penginapan Hasa, dekat Singkawang Grand Mall loh — tengah kota banget! Langsung klik Menuju lokasi sekarang ya~"
    ),
    galeri: () => (
      "Ini foto kamar tidur, tampak depan, dan kamar mandinya! Geser ke kiri atau kanan untuk lihat semuanya ya~"
    ),
  };

  if (mascotElements.quickActions) {
    mascotElements.quickActions.querySelectorAll("[data-haifa-go]").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigateFromHaifa(btn.getAttribute("data-haifa-go") || "#kalender");
      });
    });
  }

  let activeSectionId = "kalender";

  mascotElements.toggle.addEventListener("click", () => {
    cancelMascotAutoHide();
    const willOpen = !mascotElements.widget.classList.contains("is-open");
    mascotDismissed = !willOpen;
    if (willOpen) {
      const getText = sectionMessages[activeSectionId] || sectionMessages.kalender;
      notifyMascot(getText(), { open: true, excited: true });
    } else {
      setMascotOpen(false);
    }
  });

  if (mascotElements.close) {
    mascotElements.close.addEventListener("click", () => {
      cancelMascotAutoHide();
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
        } else {
          const getText = sectionMessages[topSectionId];
          if (getText) notifyMascot(getText(), { open: false });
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
  const firstChoice = modal ? modal.querySelector(".welcome-choice-button") : null;
  if (!modal) return false;

  const initialHash = (window.location.hash || "").trim();
  if (initialHash && initialHash !== "#kalender" && document.querySelector(initialHash)) {
    return false;
  }

  const STORAGE_KEY = "hasa_haifa_intro_seen";
  let alreadySeen = false;
  try {
    alreadySeen = window.sessionStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    alreadySeen = false;
  }
  if (alreadySeen) return false;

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

  function closeWelcomeModal({ showMascotIntro = true } = {}) {
    modal.hidden = true;
    document.body.style.overflow = "";
    try {
      window.sessionStorage.setItem(STORAGE_KEY, "1");
    } catch {
      // Abaikan jika sessionStorage tidak tersedia
    }
    if (showMascotIntro) {
      showMascotIntroBriefly(MASCOT_INTRO_AUTO_HIDE_MS);
    }
  }

  modal.querySelectorAll("[data-welcome-close]").forEach((el) => {
    el.addEventListener("click", () => closeWelcomeModal({ showMascotIntro: true }));
  });

  modal.querySelectorAll("[data-haifa-go]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetHash = btn.getAttribute("data-haifa-go") || "#kalender";
      closeWelcomeModal({ showMascotIntro: false });
      window.setTimeout(() => navigateFromHaifa(targetHash), 80);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) {
      closeWelcomeModal({ showMascotIntro: true });
    }
  });

  modal.hidden = false;
  document.body.style.overflow = "hidden";
  if (firstChoice) firstChoice.focus();
  return true;
}

const welcomeModalShown = initWelcomeModal();
if (!welcomeModalShown) {
  showMascotIntroBriefly(MASCOT_INTRO_AUTO_HIDE_MS);
}

if (focusSectionFromUrl("auto")) {
  window.addEventListener("load", () => {
    window.setTimeout(() => focusSectionFromUrl("auto"), 120);
  });
}

loadData();
startAutoRefresh();
