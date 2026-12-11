"""ASGI config for fastrep_project."""
import os
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "fastrep_project.settings")
application = get_asgi_application()
