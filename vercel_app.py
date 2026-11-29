"""Vercel entry point for the live research API backed by Postgres."""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

os.environ.setdefault("MARKET_EVENTS_ROOT", str(ROOT))

database_url = os.getenv("MARKET_EVENTS_DATABASE_URL") or os.getenv("DATABASE_URL")
if not database_url:
    raise RuntimeError("Configure DATABASE_URL for persistent Vercel workspace storage")

from market_events.postgres import initialize_postgres  # noqa: E402

initialize_postgres(database_url)

from market_events.api import create_app  # noqa: E402  (needs the paths above)

app = create_app(ROOT, hosted=True)
