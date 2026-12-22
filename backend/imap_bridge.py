"""
Optional Local Python IMAP Bridge for FTU Email AI Agent (@ftu.edu.vn).
Allows reading FTU Gmail inbox using Google App Password via IMAP
without needing Google Cloud OAuth Client ID setup.

Run locally:
    pip install -r requirements.txt
    uvicorn imap_bridge:app --host 127.0.0.1 --port 8000 --reload
"""

from __future__ import annotations

import email
import imaplib
from email.header import decode_header
from email.utils import parseaddr, parsedate_to_datetime
from typing import List

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

app = FastAPI(title="FTU Email IMAP Bridge", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)


class ImapFetchRequest(BaseModel):
    email: str
    app_password: str
    imap_host: str = "imap.gmail.com"
    folder: str = "INBOX"
    limit: int = 10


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
                    return payload.decode(charset, errors="replace").strip()
    else:
        payload = msg.get_payload(decode=True)
        if payload:
            charset = msg.get_content_charset() or "utf-8"
            return payload.decode(charset, errors="replace").strip()
    return ""


@app.get("/health")
def health():
    return {"status": "ok", "service": "ftu-email-imap-bridge"}


@app.post("/api/imap/fetch")
def fetch_imap_emails(req: ImapFetchRequest):
    mail = None
    try:
        mail = imaplib.IMAP4_SSL(req.imap_host)
        mail.login(req.email.strip(), req.app_password.strip())
        mail.select(req.folder)

        status, messages = mail.search(None, "ALL")
        if status != "OK":
            raise HTTPException(status_code=500, detail="Không thể truy vấn danh sách email từ IMAP.")

        ids = messages[0].split()
        latest_ids = list(reversed(ids[-max(1, min(req.limit, 30)) :]))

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
            results.append(
                {
                    "id": f"imap-{msg_id.decode('utf-8', errors='ignore')}",
                    "from_name": from_name or from_email,
                    "from_email": from_email,
                    "to_email": _decode_mime_str(parsed.get("To")) or req.email,
                    "subject": subject,
                    "received_at": received_at,
                    "body": body,
                }
            )

        return {"count": len(results), "emails": results}
    except imaplib.IMAP4.error as exc:
        raise HTTPException(status_code=401, detail=f"Đăng nhập IMAP thất bại: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Lỗi IMAP Bridge: {exc}") from exc
    finally:
        if mail is not None:
            try:
                mail.logout()
            except Exception:
                pass
