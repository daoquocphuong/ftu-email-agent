"""
Local Python IMAP Bridge for FTU Email AI Agent (@ftu.edu.vn).
Works out-of-the-box with ZERO pip installs using Python 3 standard library!

Run directly:
    python backend/imap_bridge.py

(Also supports `uvicorn imap_bridge:app --host 127.0.0.1 --port 8000` if FastAPI is installed.)
"""

from __future__ import annotations

import base64
import email
import imaplib
import json
import re
from email.header import decode_header
from email.utils import parseaddr, parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List


def _decode_mime_str(value: str | None) -> str:
    if not value:
        return ""
    parts = decode_header(value)
    decoded: List[str] = []
    for part, charset in parts:
        if isinstance(part, bytes):
            decoded.append(part.decode(charset or "utf-8", errors="replace"))
        else:
            decoded.append(str(part))
    return "".join(decoded)


def _strip_html(html_text: str) -> str:
    text = re.sub(r"<style[^>]*>[\s\S]*?</style>", " ", html_text, flags=re.I)
    text = re.sub(r"<script[^>]*>[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _extract_body(msg: email.message.Message) -> str:
    if msg.is_multipart():
        for part in msg.walk():
            content_type = part.get_content_type()
            disposition = str(part.get("Content-Disposition") or "")
            if content_type == "text/plain" and "attachment" not in disposition:
                payload = part.get_payload(decode=True)
                if payload:
                    charset = part.get_content_charset() or "utf-8"
                    return payload.decode(charset, errors="replace").strip()
        for part in msg.walk():
            if part.get_content_type() == "text/html":
                payload = part.get_payload(decode=True)
                if payload:
                    charset = part.get_content_charset() or "utf-8"
                    return _strip_html(payload.decode(charset, errors="replace"))
    else:
        payload = msg.get_payload(decode=True)
        if payload:
            charset = msg.get_content_charset() or "utf-8"
            raw = payload.decode(charset, errors="replace").strip()
            return _strip_html(raw) if msg.get_content_type() == "text/html" else raw
    return ""


def _extract_attachments(msg: email.message.Message, max_bytes: int = 4 * 1024 * 1024) -> List[Dict[str, Any]]:
    attachments: List[Dict[str, Any]] = []
    if not msg.is_multipart():
        return attachments
    for part in msg.walk():
        disposition = str(part.get("Content-Disposition") or "")
        raw_filename = part.get_filename()
        if not raw_filename and "attachment" not in disposition.lower():
            continue
        filename = _decode_mime_str(raw_filename) if raw_filename else ""
        if not filename:
            continue
        payload = part.get_payload(decode=True)
        if not payload:
            continue
        size = len(payload)
        attachments.append(
            {
                "filename": filename,
                "mime_type": part.get_content_type() or "application/octet-stream",
                "size_bytes": size,
                "base64_data": base64.b64encode(payload).decode("ascii") if size <= max_bytes else "",
            }
        )
    return attachments


def fetch_imap_emails_core(
    email_addr: str,
    app_password: str,
    imap_host: str = "imap.gmail.com",
    folder: str = "INBOX",
    limit: int = 12,
) -> Dict[str, Any]:
    clean_email = email_addr.strip()
    clean_pass = re.sub(r"\s+", "", app_password).strip()
    if not clean_email or not clean_pass:
        raise ValueError("Vui lòng nhập đầy đủ Email FTU và Gmail App Password (16 ký tự).")

    mail = None
    try:
        mail = imaplib.IMAP4_SSL(imap_host, 993)
        mail.login(clean_email, clean_pass)
        sel_status, _ = mail.select(folder, readonly=True)
        if sel_status != "OK":
            raise RuntimeError(f"Không thể mở thư mục {folder} trên máy chủ IMAP.")

        status, messages = mail.search(None, "ALL")
        if status != "OK":
            raise RuntimeError("Không thể truy vấn danh sách email từ IMAP.")

        ids = messages[0].split()
        latest_ids = list(reversed(ids[-max(1, min(limit, 30)) :]))

        results = []
        for msg_id in latest_ids:
            res_status, msg_data = mail.fetch(msg_id, "(RFC822)")
            if res_status != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
                continue
            raw_bytes = msg_data[0][1]
            parsed = email.message_from_bytes(raw_bytes)

            from_name, from_email = parseaddr(_decode_mime_str(parsed.get("From")))
            subject = _decode_mime_str(parsed.get("Subject")) or "(Không tiêu đề)"
            date_hdr = parsed.get("Date")
            try:
                received_at = parsedate_to_datetime(date_hdr).isoformat() if date_hdr else ""
            except Exception:
                received_at = ""

            body = _extract_body(parsed)
            attachments = _extract_attachments(parsed)
            results.append(
                {
                    "id": f"imap-{msg_id.decode('utf-8', errors='ignore')}",
                    "from_name": from_name or from_email,
                    "from_email": from_email,
                    "to_email": _decode_mime_str(parsed.get("To")) or clean_email,
                    "subject": subject,
                    "received_at": received_at,
                    "body": body,
                    "attachments": attachments,
                }
            )

        return {"count": len(results), "emails": results}
    except imaplib.IMAP4.error as exc:
        err_text = str(exc)
        hint = (
            "Đăng nhập IMAP thất bại! Hãy kiểm tra: "
            "(1) Phải dùng Gmail App Password 16 ký tự (tạo tại myaccount.google.com/apppasswords, không dùng mật khẩu thường); "
            "(2) Đã bật IMAP trong Cài đặt Gmail (Settings -> Forwarding and POP/IMAP -> Enable IMAP). "
            f"Chi tiết từ Google: {err_text}"
        )
        raise PermissionError(hint) from exc
    finally:
        if mail is not None:
            try:
                mail.logout()
            except Exception:
                pass


class ImapBridgeHandler(BaseHTTPRequestHandler):
    def _send_cors_headers(self):
        origin = self.headers.get("Origin") or "*"
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _send_json(self, status_code: int, payload: Dict[str, Any]):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path.rstrip("/") in ("", "/health"):
            self._send_json(200, {"status": "ok", "service": "ftu-email-imap-bridge (stdlib)"})
        else:
            self._send_json(404, {"detail": "Not found"})

    def do_POST(self):
        if self.path.rstrip("/") != "/api/imap/fetch":
            self._send_json(404, {"detail": "Endpoint not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8")
            req = json.loads(raw or "{}")
            data = fetch_imap_emails_core(
                email_addr=req.get("email", ""),
                app_password=req.get("app_password", ""),
                imap_host=req.get("imap_host", "imap.gmail.com"),
                folder=req.get("folder", "INBOX"),
                limit=int(req.get("limit", 12)),
            )
            self._send_json(200, data)
        except PermissionError as exc:
            self._send_json(401, {"detail": str(exc)})
        except ValueError as exc:
            self._send_json(400, {"detail": str(exc)})
        except Exception as exc:
            self._send_json(500, {"detail": f"Lỗi IMAP Bridge: {exc}"})

    def log_message(self, format: str, *args: Any) -> None:
        print(f"[IMAP Bridge] {self.address_string()} - {format % args}")


def run_stdlib_server(host: str = "127.0.0.1", port: int = 8000):
    server = ThreadingHTTPServer((host, port), ImapBridgeHandler)
    print(f"FTU Email IMAP Bridge dang chay tai http://{host}:{port} (Ctrl+C de dung)")
    server.serve_forever()


if __name__ == "__main__":
    run_stdlib_server()
