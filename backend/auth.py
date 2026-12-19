
from fastapi import Depends, HTTPException
from fastapi.security.http import HTTPBearer, HTTPAuthorizationCredentials

from supabase_client import get_supabase_admin

security = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security)
):
    """
    Verify the Supabase access token and return the authenticated user.
    """

    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in."
        )

    token = credentials.credentials

    try:
        supabase = get_supabase_admin()

        response = supabase.auth.get_user(token)

        user = response.user

        if not user:
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired authentication token."
            )

        return user

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Authentication failed. Please sign in again."
        )


def verify_analysis_ownership(
    analysis_id: str,
    user_id: str
):
    """
    Verify that an analysis belongs to the authenticated user.
    """

    supabase = get_supabase_admin()

    try:
        response = (
            supabase.table("analyses")
            .select("id, user_id")
            .eq("id", analysis_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )

        if not response.data:
            raise HTTPException(
                status_code=404,
                detail="Analysis not found or access denied."
            )

        return response.data

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Could not verify analysis ownership."
        )
