"""Serializers and validation helpers for Fast Rep REST API."""
import datetime as dt
import re
from typing import Any, Dict, Optional

from django.utils import timezone

from .models import (
    AIAnalysis,
    AIDetection,
    DamageCategory,
    Facility,
    Notification,
    RepairTask,
    Report,
    ReportCategory,
    ReportImage,
    ReportStatusHistory,
    ReportVerification,
    User,
)

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.]{3,20}$")
VALID_STATUSES = {Report.STATUS_WAIT, Report.STATUS_PROG, Report.STATUS_DONE}
VALID_URGENCIES = {Report.URGENCY_LOW, Report.URGENCY_MED, Report.URGENCY_HIGH}


def dt_to_ms(value: Optional[dt.datetime]) -> Optional[int]:
    if not value:
        return None
    if timezone.is_aware(value):
        return int(value.timestamp() * 1000)
    return int(timezone.make_aware(value, timezone.get_current_timezone()).timestamp() * 1000)


def serialize_user(user: User, report_count: Optional[int] = None) -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "id": user.id_user,
        "name": user.nama_pengguna,
        "full": user.nama_lengkap,
        "role": user.role,
        "nomor_identitas": user.nomor_identitas,
        "is_active": user.is_active,
        "at": dt_to_ms(user.created_at),
        "created_at": user.created_at.isoformat() if user.created_at else None,
    }
    if report_count is not None:
        data["report_count"] = report_count
    return data


def serialize_category(cat: ReportCategory) -> Dict[str, Any]:
    return {
        "id": cat.id_kategori,
        "nama": cat.nama_kategori,
        "ikon": cat.ikon or "🔧",
        "urutan": cat.urutan,
    }


def serialize_damage_category(dc: DamageCategory) -> Dict[str, Any]:
    return {
        "id": dc.id_jenis_kerusakan,
        "nama": dc.nama_jenis,
        "deskripsi": dc.deskripsi or "",
    }


def serialize_facility(fac: Facility) -> Dict[str, Any]:
    return {
        "id": fac.id_fasilitas,
        "kode": fac.kode_fasilitas,
        "nama": fac.nama_fasilitas,
        "gedung": fac.gedung or "",
        "lantai": fac.lantai or "",
        "lokasi_detail": fac.lokasi_detail or "",
        "is_active": fac.is_active,
    }


def serialize_image(img: ReportImage) -> Dict[str, Any]:
    return {
        "id": img.id_foto,
        "url": img.storage_key,
        "storage_key": img.storage_key,
        "nama_file": img.nama_file,
        "mime_type": img.mime_type,
        "ukuran_byte": img.ukuran_byte,
        "status_kualitas": img.status_kualitas,
        "diunggah_pada": img.diunggah_pada.isoformat() if img.diunggah_pada else None,
    }


def serialize_history(entry: ReportStatusHistory) -> Dict[str, Any]:
    return {
        "id": entry.id_riwayat,
        "s": entry.status_sesudah,
        "status_sebelum": entry.status_sebelum,
        "status_sesudah": entry.status_sesudah,
        "at": dt_to_ms(entry.diubah_pada),
        "diubah_pada": entry.diubah_pada.isoformat() if entry.diubah_pada else None,
        "by": entry.pengubah.nama_pengguna if entry.pengubah else "Sistem",
        "note": entry.catatan or "",
    }


def serialize_verification(v: ReportVerification) -> Dict[str, Any]:
    return {
        "id": v.id_verifikasi,
        "verifikator": v.verifikator.nama_pengguna if v.verifikator else "Sistem",
        "metode_verifikasi": v.metode_verifikasi or "",
        "hasil_verifikasi": v.hasil_verifikasi or "",
        "catatan": v.catatan or "",
        "diverifikasi_pada": v.diverifikasi_pada.isoformat() if v.diverifikasi_pada else None,
    }


def serialize_repair_task(task: RepairTask) -> Dict[str, Any]:
    return {
        "id": task.id_tugas,
        "id_laporan": task.laporan_id,
        "petugas": task.petugas.nama_pengguna,
        "petugas_nama": task.petugas.nama_lengkap,
        "pemberi_tugas": task.pemberi_tugas.nama_pengguna,
        "status_tugas": task.status_tugas,
        "persentase_progres": task.persentase_progres,
        "tindakan": task.tindakan or "",
        "ditugaskan_pada": task.ditugaskan_pada.isoformat() if task.ditugaskan_pada else None,
        "mulai_pada": task.mulai_pada.isoformat() if task.mulai_pada else None,
        "selesai_pada": task.selesai_pada.isoformat() if task.selesai_pada else None,
    }


def serialize_ai_analysis(analysis: AIAnalysis) -> Dict[str, Any]:
    return {
        "id": analysis.id_analisis,
        "id_foto": analysis.foto_id,
        "nama_model": analysis.nama_model,
        "versi_model": analysis.versi_model,
        "status_proses": analysis.status_proses,
        "persentase_kerusakan": float(analysis.persentase_kerusakan)
        if analysis.persentase_kerusakan is not None
        else None,
        "hasil_json": analysis.hasil_json,
        "dianalisis_pada": analysis.dianalisis_pada.isoformat() if analysis.dianalisis_pada else None,
        "detections": [
            {
                "id": d.id_deteksi,
                "jenis_kerusakan": d.jenis_kerusakan.nama_jenis,
                "tingkat_keparahan": d.tingkat_keparahan,
                "confidence_score": float(d.confidence_score) if d.confidence_score is not None else None,
                "bounding_box": d.bounding_box,
            }
            for d in analysis.detections.select_related("jenis_kerusakan").all()
        ],
    }


def serialize_notification(notif: Notification) -> Dict[str, Any]:
    return {
        "id": notif.id_notifikasi,
        "id_laporan": notif.laporan_id,
        "kode_laporan": notif.laporan.kode_laporan if notif.laporan else None,
        "judul": notif.judul,
        "pesan": notif.pesan,
        "dibuat_pada": notif.dibuat_pada.isoformat() if notif.dibuat_pada else None,
        "dibaca_pada": notif.dibaca_pada.isoformat() if notif.dibaca_pada else None,
        "is_read": notif.dibaca_pada is not None,
    }


def serialize_report(report: Report, include_details: bool = False) -> Dict[str, Any]:
    """Serialize Report in a shape directly compatible with Fast Rep frontend & REST clients."""
    images = list(report.images.all())
    first_photo = images[0].storage_key if images else ""
    history_items = list(report.history.all())

    data: Dict[str, Any] = {
        "id": report.id_laporan,
        "no": report.kode_laporan,
        "user": report.pelapor.nama_pengguna,
        "user_full": report.pelapor.nama_lengkap,
        "nama": report.nama_barang,
        "kat": report.kategori.nama_kategori,
        "kat_id": report.kategori_id,
        "kat_ikon": report.kategori.ikon or "🔧",
        "fasilitas_id": report.fasilitas_id,
        "lokasi": report.lokasi_barang,
        "tgl": report.tanggal_kerusakan.isoformat(),
        "urg": report.tingkat_urgensi,
        "desk": report.deskripsi_kerusakan or "",
        "foto": first_photo,
        "status": report.status_laporan,
        "at": dt_to_ms(report.waktu_dibuat),
        "waktu_dibuat": report.waktu_dibuat.isoformat() if report.waktu_dibuat else None,
        "updated_at": report.updated_at.isoformat() if report.updated_at else None,
        "log": [serialize_history(h) for h in history_items],
    }
    if include_details:
        data["images"] = [serialize_image(img) for img in images]
        data["verifications"] = [serialize_verification(v) for v in report.verifications.all()]
        data["repair_tasks"] = [serialize_repair_task(t) for t in report.repair_tasks.all()]
        analyses = []
        for img in images:
            for a in img.analyses.all():
                analyses.append(serialize_ai_analysis(a))
        data["ai_analyses"] = analyses
    return data
