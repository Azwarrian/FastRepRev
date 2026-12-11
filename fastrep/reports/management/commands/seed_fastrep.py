"""Management command to seed initial Fast Rep reference data and demo admin account."""
from django.core.management.base import BaseCommand

from reports.auth import hash_password
from reports.models import DamageCategory, ReportCategory, User

DEFAULT_CATEGORIES = [
    ("Listrik", "💡", 1),
    ("AC & pendingin", "❄️", 2),
    ("Furnitur", "🪑", 3),
    ("Komputer & elektronik", "💻", 4),
    ("Air & sanitasi", "🚰", 5),
    ("Bangunan", "🧱", 6),
    ("Lainnya", "🔧", 7),
]

DEFAULT_DAMAGE_CATEGORIES = [
    ("Retak", "Keretakan pada dinding, lantai, atau perabot"),
    ("Pecah", "Kaca, keramik, atau komponen pecah"),
    ("Kebocoran", "Kebocoran pipa, atap, atau AC"),
    ("Kelistrikan", "Gangguan lampu, stop kontak, atau instalasi listrik"),
]


class Command(BaseCommand):
    help = "Seed initial Fast Rep categories, damage types, and demo admin (admin/admin123)."

    def handle(self, *args, **options):
        for nama, ikon, urutan in DEFAULT_CATEGORIES:
            ReportCategory.objects.update_or_create(
                nama_kategori=nama,
                defaults={"ikon": ikon, "urutan": urutan},
            )

        for nama, deskripsi in DEFAULT_DAMAGE_CATEGORIES:
            DamageCategory.objects.update_or_create(
                nama_jenis=nama,
                defaults={"deskripsi": deskripsi},
            )

        admin_user, created = User.objects.get_or_create(
            nama_pengguna="admin",
            defaults={
                "nama_lengkap": "Administrator",
                "password_hash": hash_password("admin123"),
                "role": User.ROLE_ADMIN,
                "is_active": True,
            },
        )
        status_msg = "created" if created else "already exists"
        self.stdout.write(
            self.style.SUCCESS(
                f"Fast Rep seed complete (categories: {len(DEFAULT_CATEGORIES)}, "
                f"damage types: {len(DEFAULT_DAMAGE_CATEGORIES)}, admin: {status_msg})."
            )
        )
