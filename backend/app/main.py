from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api import auth, catalog, register, reports, sales, settings as settings_api
from app.core.config import settings
from app.services.uploads import UPLOAD_DIR, USE_BLOB

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description=(
        "Multi-tenant point of sale.\n\n"
        "Pure JSON + JWT bearer auth with no session coupling, so the web app "
        "and a future native mobile client are peers against the same API. "
        "The OpenAPI schema at `/openapi.json` can generate a typed mobile client."
    ),
    openapi_url="/openapi.json",
    docs_url="/docs",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# With Blob storage, images are served from the store's own URLs.
if not USE_BLOB:
    app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

api_prefix = settings.api_v1_prefix
app.include_router(auth.router, prefix=api_prefix)
app.include_router(settings_api.router, prefix=api_prefix)
app.include_router(catalog.router, prefix=api_prefix)
app.include_router(register.router, prefix=api_prefix)
app.include_router(sales.router, prefix=api_prefix)
app.include_router(reports.router, prefix=api_prefix)


@app.get("/health", tags=["meta"])
async def health() -> dict[str, str]:
    return {"status": "ok"}
