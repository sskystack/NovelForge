import secrets

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from novelforge.ai.agent_models import LocalAIConfig, MCPServer
from novelforge.database import get_db
from novelforge.errors import Problem
from novelforge.identity.dependencies import (
    get_current_user,
    get_session_token,
    get_settings,
    require_allowed_origin,
    require_csrf,
)
from novelforge.identity.models import AuthSession, User
from novelforge.identity.schemas import UserCreate, UserLogin, UserRead
from novelforge.identity.security import (
    authenticate,
    create_session,
    hash_session_token,
    password_hasher,
)
from novelforge.projects.models import Novel
from novelforge.settings import Settings

router = APIRouter(prefix="/auth", tags=["identity"])

DESKTOP_AUTHOR_EMAIL = "desktop-author@example.org"
DESKTOP_AUTHOR_NAME = "Local Author"


def set_session_cookies(
    response: Response,
    settings: Settings,
    session_token: str,
    csrf_token: str,
) -> None:
    max_age = settings.session_ttl_hours * 60 * 60
    response.set_cookie(
        settings.session_cookie_name,
        session_token,
        max_age=max_age,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite.lower(),
        path="/",
    )
    response.set_cookie(
        settings.csrf_cookie_name,
        csrf_token,
        max_age=max_age,
        httponly=False,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite.lower(),
        path="/",
    )


def clear_session_cookies(response: Response, settings: Settings) -> None:
    for cookie_name, http_only in (
        (settings.session_cookie_name, True),
        (settings.csrf_cookie_name, False),
    ):
        response.delete_cookie(
            cookie_name,
            path="/",
            secure=settings.session_cookie_secure,
            httponly=http_only,
            samesite=settings.session_cookie_samesite.lower(),
        )


def desktop_author(db: Session) -> User:
    """Return the single local-desktop author and adopt pre-guest projects.

    Desktop databases are deliberately single-author. Older releases created
    account rows even though their data lives in the same local SQLite file;
    assigning their novels to this stable local author keeps those projects
    reachable after the login screen is removed.
    """
    user = db.scalar(select(User).where(User.email == DESKTOP_AUTHOR_EMAIL))
    if user is None:
        user = User(
            email=DESKTOP_AUTHOR_EMAIL,
            password_hash=password_hasher.hash(secrets.token_urlsafe(32)),
            display_name=DESKTOP_AUTHOR_NAME,
        )
        db.add(user)
        db.flush()
    legacy_ids = db.scalars(select(User.id).where(User.id != user.id).limit(2)).all()
    if len(legacy_ids) == 1:
        legacy_id = legacy_ids[0]
        config = db.get(LocalAIConfig, legacy_id)
        if config is not None and db.get(LocalAIConfig, user.id) is None:
            db.add(LocalAIConfig(owner_id=user.id, configuration=config.configuration))
        existing_names = set(
            db.scalars(select(MCPServer.name).where(MCPServer.owner_id == user.id))
        )
        for server in db.scalars(select(MCPServer).where(MCPServer.owner_id == legacy_id)):
            if server.name not in existing_names:
                server.owner_id = user.id
                existing_names.add(server.name)
    db.execute(
        update(Novel)
        .where(Novel.owner_user_id != user.id)
        .values(owner_user_id=user.id)
    )
    db.commit()
    db.refresh(user)
    return user


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register(
    payload: UserCreate,
    response: Response,
    db: Session = Depends(get_db),
    _origin: None = Depends(require_allowed_origin),
) -> User:
    user = User(
        email=str(payload.email).strip().lower(),
        password_hash=password_hasher.hash(payload.password),
        display_name=payload.display_name.strip(),
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise Problem(
            409,
            "EMAIL_ALREADY_EXISTS",
            "Email already registered",
            "An account with this email already exists.",
        ) from error
    db.refresh(user)
    response.headers["Cache-Control"] = "no-store"
    return user


@router.post("/local", response_model=UserRead)
def local_desktop_login(
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    """Bootstrap the desktop-only local author without a password prompt."""
    if settings.app_env.lower() != "desktop":
        raise Problem(
            404,
            "LOCAL_DESKTOP_AUTH_UNAVAILABLE",
            "Local desktop sign-in unavailable",
            "This endpoint is available only in the packaged local application.",
        )
    user = desktop_author(db)
    session_token, csrf_token, _session = create_session(db, user, settings.session_ttl_hours)
    set_session_cookies(response, settings, session_token, csrf_token)
    # The WebView uses the bearer token because loopback cookies are not
    # consistently shared across Tauri's custom origin on every platform.
    response.headers["X-NovelForge-Session"] = session_token
    response.headers["Cache-Control"] = "no-store"
    return user


@router.post("/login", response_model=UserRead)
def login(
    payload: UserLogin,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _origin: None = Depends(require_allowed_origin),
) -> User:
    user = authenticate(db, str(payload.email), payload.password)
    if user is None:
        raise Problem(401, "INVALID_CREDENTIALS", "Login failed", "Email or password is incorrect.")

    old_token = get_session_token(request, settings)
    if old_token:
        db.execute(
            delete(AuthSession).where(AuthSession.token_hash == hash_session_token(old_token))
        )
        db.commit()
    session_token, csrf_token, _session = create_session(db, user, settings.session_ttl_hours)
    set_session_cookies(response, settings, session_token, csrf_token)
    if request.headers.get("origin") in {
        "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"
    }:
        response.headers["X-NovelForge-Session"] = session_token
    response.headers["Cache-Control"] = "no-store"
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    _origin: None = Depends(require_allowed_origin),
    _csrf: None = Depends(require_csrf),
) -> Response:
    token = get_session_token(request, settings)
    if token:
        db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_session_token(token)))
        db.commit()
    clear_session_cookies(response, settings)
    response.status_code = status.HTTP_204_NO_CONTENT
    response.headers["Cache-Control"] = "no-store"
    return response


@router.get("/me", response_model=UserRead)
def me(
    response: Response,
    user: User = Depends(get_current_user),
) -> User:
    response.headers["Cache-Control"] = "no-store"
    return user
