import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

# backend/uploads — served back out at /uploads by the StaticFiles mount in main.py.
UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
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
    (UPLOAD_DIR / filename).write_bytes(contents)
    return f"/uploads/{filename}"
