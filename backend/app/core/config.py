from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _asyncpg_url(url: str) -> str:
    """Make any Postgres URL usable by SQLAlchemy's asyncpg driver.

    Hosted providers hand out libpq-style URLs ("postgres://...?sslmode=require").
    asyncpg wants the "+asyncpg" scheme and spells TLS as "ssl", and it rejects
    libpq-only parameters such as channel_binding.
    """
    parts = urlsplit(url)
    scheme = parts.scheme.split("+")[0]
    if scheme not in ("postgres", "postgresql"):
        return url
    query: list[tuple[str, str]] = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        if key == "sslmode":
            if value != "disable":
                query.append(("ssl", "require"))
        elif key != "channel_binding":
            query.append((key, value))
    return urlunsplit(("postgresql+asyncpg", parts.netloc, parts.path, urlencode(query), parts.fragment))


class Settings(BaseSettings):
    """Application settings, loaded from environment / .env."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Boutique POS API"
    api_v1_prefix: str = "/api/v1"

    database_url: str
    # Set by a hosted Postgres that also offers a pooled URL (e.g. Neon). The
    # direct one is preferred: asyncpg's prepared statements do not survive a
    # transaction-mode pooler.
    database_url_unpooled: str | None = None
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 30

    cors_origins: str = "http://localhost:3000"

    # --- Sessions (Redis) --------------------------------------------------
    # Access tokens are only ever valid if a matching session still exists in
    # Redis, so revoking a session (logout, admin action) takes effect on the
    # very next request instead of waiting out the token's natural expiry.
    redis_host: str = "localhost"
    redis_port: int = 6379
    redis_db: int = 0
    redis_password: str | None = None
    # A complete URL (e.g. "rediss://..." from a hosted Redis) wins over the
    # host/port/db/password fields above, which only describe plain local Redis.
    redis_url_override: str | None = Field(
        default=None, validation_alias=AliasChoices("REDIS_URL", "KV_URL")
    )
    max_sessions_per_user: int = 5
    permission_cache_ttl_seconds: int = 3600

    # Cookies can't be Secure over plain http, which local dev is. Set this
    # true only behind https.
    cookie_secure: bool = False

    @property
    def async_database_url(self) -> str:
        return _asyncpg_url(self.database_url_unpooled or self.database_url)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def redis_url(self) -> str:
        if self.redis_url_override:
            return self.redis_url_override
        auth = f":{self.redis_password}@" if self.redis_password else ""
        return f"redis://{auth}{self.redis_host}:{self.redis_port}/{self.redis_db}"


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]


settings = get_settings()
