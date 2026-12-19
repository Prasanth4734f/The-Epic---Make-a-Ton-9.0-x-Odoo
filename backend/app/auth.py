"""Authentication, password hashing, JWT session management, and RBAC for Dharti MVP.

Owned by C4 (Prasanth). Shared interface for C1, C2, C3, and C4 routers.
"""

from datetime import datetime, timedelta, timezone
import os
from typing import Callable

import bcrypt
from dotenv import load_dotenv
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Response, status
import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User, UserRole
from app.schemas import AuthTokenOut, LoginRequest, UserOut, ok

load_dotenv()

SECRET_KEY = os.getenv("SECRET_KEY", "dharti-dev-secret-change-in-production")
ALGORITHM = os.getenv("ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))
COOKIE_NAME = "dharti_access_token"

router = APIRouter(prefix="/auth", tags=["Authentication"])


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using salted bcrypt."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(plain_password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: User) -> str:
    """Issue a signed JWT containing user ID, role, and token_version."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "username": user.username,
        "role": user.role.value,
        "ver": user.token_version,
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _extract_token(
    authorization: str | None = Header(default=None),
    cookie_token: str | None = Cookie(default=None, alias=COOKIE_NAME),
) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    return cookie_token


def get_current_user(
    token: str | None = Depends(_extract_token),
    db: Session = Depends(get_db),
) -> User:
    """Resolve and validate the authenticated user from JWT."""
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Authentication credentials were not provided"},
        )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
        token_ver = int(payload["ver"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Invalid or expired authentication token"},
        )

    user = db.scalar(select(User).where(User.id == user_id))
    if not user or not user.is_active or user.token_version != token_ver:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "SESSION_REVOKED", "message": "Session is inactive or has been logged out"},
        )
    return user


def require_roles(*allowed_roles: UserRole) -> Callable[[User], User]:
    """FastAPI dependency factory enforcing backend RBAC."""

    def _role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "FORBIDDEN",
                    "message": f"Role '{current_user.role.value}' is not authorized for this operation",
                },
            )
        return current_user

    return _role_checker


@router.post("/login")
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    """Authenticate user with username and password, returning JWT and setting HTTP-only cookie."""
    user = db.scalar(select(User).where(User.username == payload.username))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid username or password"},
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "ACCOUNT_DISABLED", "message": "User account is disabled"},
        )

    token = create_access_token(user)
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    data = AuthTokenOut(
        access_token=token,
        expires_in_minutes=ACCESS_TOKEN_EXPIRE_MINUTES,
        user=UserOut.model_validate(user),
    ).model_dump(mode="json")
    return ok(data=data, message="Login successful")


@router.post("/logout")
def logout(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Invalidate current session by bumping token_version and clearing auth cookie."""
    current_user.token_version += 1
    db.commit()
    response.delete_cookie(key=COOKIE_NAME)
    return ok(data=None, message="Logged out successfully")


@router.get("/me")
def me(current_user: User = Depends(get_current_user)):
    """Return currently authenticated user profile and role."""
    return ok(data=UserOut.model_validate(current_user).model_dump(mode="json"), message="Authenticated user")
