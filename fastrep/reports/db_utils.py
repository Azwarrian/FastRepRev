"""Database & media helpers supporting both SQLite local mode and PostgreSQL schema.sql mode."""
import base64
import binascii
import os
import uuid
from io import BytesIO
from pathlib import Path
from typing import Optional, Tuple

from django.conf import settings
from django.db import connection, transaction
from PIL import Image, UnidentifiedImageError

from .models import Report, ReportSequence


def generate_report_code() -> str:
    """Generate monotonic ticket code FR-0001, FR-0002, ... without reusing deleted codes."""
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            try:
                cursor.execute("SELECT fn_kode_laporan()")
                row = cursor.fetchone()
                if row and row[0]:
                    return row[0]
            except Exception:
                pass

    with transaction.atomic():
        seq, _ = ReportSequence.objects.select_for_update().get_or_create(
            name="report_code_seq",
            defaults={"last_value": 0},
        )
        max_existing = 0
        for code in Report.objects.values_list("kode_laporan", flat=True):
            if code and code.startswith("FR-"):
                suffix = code[3:]
                if suffix.isdigit():
                    max_existing = max(max_existing, int(suffix))
        next_val = max(seq.last_value, max_existing) + 1
        seq.last_value = next_val
        seq.save(update_fields=["last_value"])
        return f"FR-{next_val:04d}" if next_val < 10000 else f"FR-{next_val}"


def _process_and_save_bytes(raw_bytes: bytes, original_name: str = "photo.jpg") -> Tuple[str, str, str, int]:
    """Validate image, normalize/resize to max 800px JPEG, and store under MEDIA_ROOT/reports/."""
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise ValueError("Ukuran foto maksimal 15 MB.")

    try:
        with Image.open(BytesIO(raw_bytes)) as img:
            img.load()
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            elif img.mode == "L":
                img = img.convert("RGB")

            max_side = max(img.width, img.height)
            if max_side > 800:
                ratio = 800.0 / max_side
                new_size = (max(1, int(img.width * ratio)), max(1, int(img.height * ratio)))
                img = img.resize(new_size, Image.Resampling.LANCZOS)

            out_buf = BytesIO()
            img.save(out_buf, format="JPEG", quality=80, optimize=True)
            final_bytes = out_buf.getvalue()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("File foto tidak valid atau rusak.") from exc

    rel_dir = Path("reports")
    abs_dir = Path(settings.MEDIA_ROOT) / rel_dir
    abs_dir.mkdir(parents=True, exist_ok=True)

    filename = f"{uuid.uuid4().hex}.jpg"
    abs_path = abs_dir / filename
    abs_path.write_bytes(final_bytes)

    storage_key = f"{settings.MEDIA_URL.rstrip('/')}/reports/{filename}"
    clean_name = os.path.basename(original_name or filename)[:255]
    return storage_key, clean_name, "image/jpeg", len(final_bytes)


def save_report_image_from_upload(uploaded_file) -> Tuple[str, str, str, int]:
    """Save a Django UploadedFile to MEDIA_ROOT/reports/."""
    if uploaded_file.size > 15 * 1024 * 1024:
        raise ValueError("Ukuran foto maksimal 15 MB.")
    raw_bytes = uploaded_file.read()
    return _process_and_save_bytes(raw_bytes, uploaded_file.name)


def save_report_image_from_data_url(data_url: str) -> Tuple[str, str, str, int]:
    """Decode a data:image/...;base64,... string and save to MEDIA_ROOT/reports/."""
    if not data_url or not isinstance(data_url, str):
        raise ValueError("Foto kerusakan wajib diunggah.")
    if not data_url.startswith("data:image/"):
        raise ValueError("Format foto harus berupa gambar (data URL atau file upload).")
    if ";base64," not in data_url:
        raise ValueError("Format data URL foto tidak valid.")

    header, b64_data = data_url.split(";base64,", 1)
    ext = header.split("/")[-1].split(";")[0] or "jpg"
    try:
        raw_bytes = base64.b64decode(b64_data, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Data base64 foto tidak valid.") from exc
    return _process_and_save_bytes(raw_bytes, f"upload.{ext}")


def delete_stored_image(storage_key: Optional[str]) -> None:
    """Delete a locally stored report image file if it lives under MEDIA_ROOT."""
    if not storage_key:
        return
    media_prefix = settings.MEDIA_URL.rstrip("/") + "/"
    if storage_key.startswith(media_prefix):
        rel_path = storage_key[len(media_prefix):]
        target = (Path(settings.MEDIA_ROOT) / rel_path).resolve()
        media_root = Path(settings.MEDIA_ROOT).resolve()
        if media_root in target.parents and target.is_file():
            try:
                target.unlink()
            except OSError:
                pass
