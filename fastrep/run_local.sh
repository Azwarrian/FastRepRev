#!/usr/bin/env bash
set -e
echo "=== Menjalankan Fast Rep (Django Local Server) ==="
python3 manage.py migrate
python3 manage.py runserver 127.0.0.1:8000
