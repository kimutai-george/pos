import os
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

# backend/uploads — served back out at /uploads by the StaticFiles mount in main.py.
UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"

# A hosted deployment has no disk that outlives a request, so images go to
# Vercel Blob instead. The project being connected to a Blob store is what
# sets these variables; locally neither exists and files stay on disk.
USE_BLOB = bool(os.environ.get("BLOB_STORE_ID") or os.environ.get("BLOB_READ_WRITE_TOKEN"))

if not USE_BLOB:
    UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_IMAGE_BYTES = 5 * 1024 * 1024


async def save_uploaded_image(file: UploadFile) -> str:
    """Validate and persist an uploaded image, returning its relative URL.

    Shared by every "upload a photo" flow (products, shop logos, ...) so the
    validation rules and storage convention never drift between them.
    """
    ext = ALLOWED_IMAGE_TYPES.get(file.content_type or "")
    if ext is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Only JPEG, PNG, WEBP or GIF images are allowed.",
        )

    contents = await file.read()
    if len(contents) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image must be under 5MB.",
        )

    # A generated name, never the client's filename, so there's no path
    # traversal or collision to worry about.
    filename = f"{uuid.uuid4().hex}{ext}"

    if USE_BLOB:
        from vercel import blob  # only installed/needed on a hosted deployment

        uploaded = await blob.put_blob(
            f"uploads/{filename}",
            contents,
            access="public",
            content_type=file.content_type,
        )
        # An absolute URL; the frontend's imageSrc() passes those through.
        return uploaded.url

    (UPLOAD_DIR / filename).write_bytes(contents)
    return f"/uploads/{filename}"
