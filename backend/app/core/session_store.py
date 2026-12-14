import time
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.redis_client import redis_client
from app.models import User
from app.services.permissions import get_user_permission_codes

SESSION_TTL = timedelta(days=settings.refresh_token_expire_days)


class SessionStore:
    """Redis-backed session state, layered on top of stateless JWTs.

    A JWT can't be revoked before it expires on its own — this store is what
    makes logout (or an admin forcing a user out) take effect immediately: an
    access token is only accepted if it's still the *latest* one recorded for
    some active session, and revoking a session removes that record.
    """

    def __init__(self, redis):
        self.redis = redis

    async def add_session(
        self,
        *,
        user: User,
        refresh_token: str,
        access_token: str,
        user_agent: str | None,
        ip_address: str | None,
    ) -> None:
        session_key = f"session:{refresh_token}"
        user_sessions_key = f"user_sessions:{user.id}"

        pipe = self.redis.pipeline()
        pipe.hset(
            session_key,
            mapping={
                "user_id": str(user.id),
                "tenant_id": str(user.tenant_id),
                "latest_access_token": access_token,
                "user_agent": user_agent or "unknown",
                "ip_address": ip_address or "unknown",
                "created_at": str(time.time()),
            },
        )
        pipe.expire(session_key, SESSION_TTL)
        pipe.zadd(user_sessions_key, {refresh_token: time.time()})
        pipe.expire(user_sessions_key, SESSION_TTL)
        await pipe.execute()

        # Cap concurrent sessions per user; evict the oldest over the limit.
        count = await self.redis.zcard(user_sessions_key)
        if count > settings.max_sessions_per_user:
            to_remove = count - settings.max_sessions_per_user
            popped = await self.redis.zpopmin(user_sessions_key, count=to_remove)
            for member, _score in popped:
                await self.redis.delete(f"session:{member}")

    async def get_session(self, refresh_token: str) -> dict | None:
        data = await self.redis.hgetall(f"session:{refresh_token}")
        return data or None

    async def update_access_token(self, refresh_token: str, new_access_token: str) -> None:
        session_key = f"session:{refresh_token}"
        if await self.redis.exists(session_key):
            await self.redis.hset(session_key, "latest_access_token", new_access_token)

    async def revoke_session(self, user_id: int, refresh_token: str) -> None:
        pipe = self.redis.pipeline()
        pipe.delete(f"session:{refresh_token}")
        pipe.zrem(f"user_sessions:{user_id}", refresh_token)
        await pipe.execute()

    async def revoke_all_sessions(self, user_id: int) -> None:
        user_sessions_key = f"user_sessions:{user_id}"
        tokens = await self.redis.zrange(user_sessions_key, 0, -1)
        pipe = self.redis.pipeline()
        for token in tokens:
            pipe.delete(f"session:{token}")
        pipe.delete(user_sessions_key)
        pipe.delete(f"user_perms:{user_id}")
        await pipe.execute()

    async def is_access_token_valid(self, user_id: int, access_token: str) -> bool:
        tokens = await self.redis.zrange(f"user_sessions:{user_id}", 0, -1)
        for token in tokens:
            latest = await self.redis.hget(f"session:{token}", "latest_access_token")
            if latest == access_token:
                return True
        return False

    async def get_refresh_token_by_access_token(
        self, user_id: int, access_token: str
    ) -> str | None:
        tokens = await self.redis.zrange(f"user_sessions:{user_id}", 0, -1)
        for token in tokens:
            latest = await self.redis.hget(f"session:{token}", "latest_access_token")
            if latest == access_token:
                return token
        return None

    # --- Permission cache ----------------------------------------------------
    # Permissions aren't embedded in the JWT (that would make them just as
    # unrevocable as the token itself); they're looked up per-request instead,
    # cached in Redis so that lookup doesn't hit Postgres every time.

    async def get_user_permissions(self, user: User, db: AsyncSession) -> list[str]:
        cache_key = f"user_perms:{user.id}"
        cached = await self.redis.smembers(cache_key)
        if cached:
            return list(cached)

        codes = await get_user_permission_codes(db, user)
        if codes:
            await self.redis.sadd(cache_key, *codes)
            await self.redis.expire(cache_key, settings.permission_cache_ttl_seconds)
        return codes

    async def invalidate_user_permissions(self, user_id: int) -> None:
        """Call after granting/revoking a user-specific permission so the
        change is visible on their very next request."""
        await self.redis.delete(f"user_perms:{user_id}")


session_store = SessionStore(redis_client)
