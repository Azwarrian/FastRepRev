from django.db import migrations
from reports.auth import hash_password


def seed_initial_data(apps, schema_editor):
    ReportCategory = apps.get_model("reports", "ReportCategory")
    DamageCategory = apps.get_model("reports", "DamageCategory")
    User = apps.get_model("reports", "User")

    categories = [
        ("Listrik", "💡", 1),
        ("AC & pendingin", "❄️", 2),
        ("Furnitur", "🪑", 3),
        ("Komputer & elektronik", "💻", 4),
        ("Air & sanitasi", "🚰", 5),
        ("Bangunan", "🧱", 6),
        ("Lainnya", "🔧", 7),
    ]
    for nama, ikon, urutan in categories:
        ReportCategory.objects.update_or_create(
            nama_kategori=nama,
            defaults={"ikon": ikon, "urutan": urutan},
        )

    damage_types = [
        ("Retak", "Keretakan pada dinding, lantai, atau perabot"),
        ("Pecah", "Kaca, keramik, atau komponen pecah"),
        ("Kebocoran", "Kebocoran pipa, atap, atau AC"),
        ("Kelistrikan", "Gangguan lampu, stop kontak, atau instalasi listrik"),
    ]
    for nama, deskripsi in damage_types:
        DamageCategory.objects.update_or_create(
            nama_jenis=nama,
            defaults={"deskripsi": deskripsi},
        )

    if not User.objects.filter(nama_pengguna__iexact="admin").exists():
        User.objects.create(
            nama_pengguna="admin",
            nama_lengkap="Administrator",
            password_hash=hash_password("admin123"),
            role="admin",
            is_active=True,
        )


def unseed_initial_data(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("reports", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_initial_data, unseed_initial_data),
    ]
