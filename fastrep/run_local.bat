@echo off
echo === Menjalankan Fast Rep (Django Local Server) ===
if not exist db.sqlite3 (
    python manage.py migrate
)
python manage.py runserver 127.0.0.1:8000
