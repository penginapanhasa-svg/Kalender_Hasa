import csv
import io
import json
from datetime import date, datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


SHEET_ID = "1z4kvC14xiNYgykv_8X3R70SGmDsIK2yUWZn7b1YYTOI"
CSV_URL = (
    f"https://docs.google.com/spreadsheets/d/{SHEET_ID}"
    "/gviz/tq?tqx=out:csv&sheet=Booking&tq=select%20D%2CE%2CF%2CG"
)
ROOM_NAMES = ("Almaheera", "Deenaya")
ROOM_BY_NUMBER = {"5": "Almaheera", "6": "Deenaya"}
WEEKDAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
PROJECT_ROOT = Path(__file__).resolve().parent


def parse_sheet_date(value: str) -> date:
    return datetime.strptime(value.strip(), "%d/%m/%Y").date()


def load_calendar_records() -> list[dict[str, object]]:
    request = Request(CSV_URL, headers={
        "User-Agent": "HASa local calendar",
        "Cache-Control": "no-cache",
    })
    with urlopen(request, timeout=10) as upstream:
        contents = upstream.read().decode("utf-8-sig")

    reader = csv.DictReader(io.StringIO(contents))
    headers = reader.fieldnames or []
    header_map = {h.strip().lower(): h for h in headers if h}
    label_column = header_map.get("label_kalender") or header_map.get("label_kalendar") or ""
    room_column = header_map.get("kamar", "")
    required = {"Check_in", "Check_out"}
    missing = required.difference(reader.fieldnames or ())
    if not label_column and not room_column:
        missing.add("label_kalender atau kamar")
    if missing:
        raise ValueError(f"Kolom spreadsheet tidak ditemukan: {', '.join(sorted(missing))}.")

    bookings: list[dict[str, object]] = []
    for row in reader:
        label_room = (row.get(label_column) or "").strip()
        room_number = (row.get(room_column) or "").strip()
        room = label_room if label_room in ROOM_NAMES else ROOM_BY_NUMBER.get(room_number, "")
        if room not in ROOM_NAMES:
            continue

        try:
            check_in = parse_sheet_date(row["Check_in"] or "")
            check_out = parse_sheet_date(row["Check_out"] or "")
        except ValueError as error:
            raise ValueError(f"Tanggal pemesanan untuk kamar {room} tidak valid.") from error

        if check_out <= check_in:
            raise ValueError(f"Tanggal pemesanan untuk kamar {room} tidak valid.")
        bookings.append({"room": room, "check_in": check_in, "check_out": check_out})

    if not bookings:
        raise ValueError("Tidak ada pemesanan untuk Almaheera atau Deenaya.")

    today = date.today()
    first_day = min(today, *(booking["check_in"] for booking in bookings))
    last_day = max(today + timedelta(days=365), *(booking["check_out"] for booking in bookings))
    records: list[dict[str, object]] = []
    current_day = first_day

    while current_day <= last_day:
        occupied_rooms = {
            room: any(
                booking["room"] == room
                and booking["check_in"] <= current_day < booking["check_out"]
                for booking in bookings
            )
            for room in ROOM_NAMES
        }
        rooms_to_clean = {
            room: any(
                booking["room"] == room and booking["check_out"] == current_day
                for booking in bookings
            )
            for room in ROOM_NAMES
        }
        total_occupied = sum(occupied_rooms.values())
        records.append({
            "date": current_day.isoformat(),
            "weekday": WEEKDAYS[current_day.weekday()],
            "rooms": occupied_rooms,
            "roomsToClean": rooms_to_clean,
            "totalCapacity": len(ROOM_NAMES),
            "totalOccupied": total_occupied,
            "totalOccupancy": total_occupied / len(ROOM_NAMES) * 100,
        })
        current_day += timedelta(days=1)

    return records


class CalendarHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args: object, **kwargs: object) -> None:
        super().__init__(*args, directory=str(PROJECT_ROOT), **kwargs)

    def do_GET(self) -> None:
        if urlsplit(self.path).path != "/api/calendar":
            super().do_GET()
            return

        try:
            records = load_calendar_records()
        except (OSError, TimeoutError, URLError, UnicodeError, csv.Error, ValueError) as error:
            print(f"Gagal membaca data kamar Google Sheets: {error}")
            self.send_json(502, {
                "error": "Tidak dapat membaca data Google Sheets. Periksa akses berbagi spreadsheet.",
            })
            return

        self.send_json(200, {"records": records})

    def do_POST(self) -> None:
        if urlsplit(self.path).path == "/api/visitors":
            self.send_json(503, {
                "error": "Penghitung pengunjung bersama hanya aktif di Vercel dengan konfigurasi Upstash.",
            })
            return
        self.send_json(405, {"error": "Metode tidak diizinkan."}, allow_get=True)

    def send_json(self, status: int, payload: dict[str, object], allow_get: bool = False) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if allow_get:
            self.send_header("Allow", "GET")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    address = ("127.0.0.1", 8000)
    with ThreadingHTTPServer(address, CalendarHandler) as server:
        print(f"Kalender lokal berjalan di http://{address[0]}:{address[1]}")
        server.serve_forever()
