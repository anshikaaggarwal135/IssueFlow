
from datetime import datetime, timedelta, timezone
from jose import jwt, JWTError
from passlib.context import CryptContext
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import User


pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Use HTTP Bearer authentication instead of OAuth2 password flow
bearer = HTTPBearer(auto_error=False)


def hash_password(password):
    return pwd.hash(password)


def verify_password(password, hashed):
    return pwd.verify(password, hashed)


def make_token(user_id):
    exp = datetime.now(timezone.utc) + timedelta(
        minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )

    return jwt.encode(
        {"sub": str(user_id), "exp": exp},
        settings.SECRET_KEY,
        algorithm="HS256"
    )


def current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db)
):
    error = HTTPException(
        status_code=401,
        detail="Invalid or expired authentication token",
        headers={"WWW-Authenticate": "Bearer"}
    )

    if not credentials:
        raise error

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=["HS256"]
        )

        user_id = int(payload.get("sub"))

    except (JWTError, TypeError, ValueError):
        raise error

    user = db.get(User, user_id)

    if not user:
        raise error

    return user
