
import os
from pathlib import Path
from functools import lru_cache

from dotenv import load_dotenv
from supabase import Client, create_client

# Load backend/.env regardless of the directory used to start FastAPI.
load_dotenv(Path(__file__).with_name(".env"))


def get_supabase_config():
    """Read and validate private Supabase configuration."""

    url = os.getenv("SUPABASE_URL")
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

    if not url:
        raise RuntimeError(
            "SUPABASE_URL is missing from backend/.env"
        )

    if not service_role_key:
        raise RuntimeError(
            "SUPABASE_SERVICE_ROLE_KEY is missing from backend/.env"
        )

    return url, service_role_key


@lru_cache(maxsize=1)
def get_supabase_admin() -> Client:
    """
    Return the server-side Supabase client.

    This client uses the service-role key.
    NEVER import or expose it in frontend code.
    """

    url, service_role_key = get_supabase_config()

    return create_client(url, service_role_key)
