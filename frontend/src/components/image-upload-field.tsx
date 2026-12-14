"use client";

import { useRef, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { ApiError, imageSrc } from "@/lib/api";
import { Button } from "@/components/ui";

/** Upload-first, attach-second, same two-step flow everywhere a photo can be
 * attached to something (product photos, shop logos, ...) — parameterized by
 * which endpoint actually receives the file. */
export function ImageUploadField({
  value,
  onChange,
  upload,
  hint = "Optional. JPEG, PNG, WEBP or GIF, up to 5MB.",
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  upload: (file: File) => Promise<{ url: string }>;
  hint?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);
    setUploading(true);
    try {
      const { url } = await upload(file);
      onChange(url);
      setPreviewUrl(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not upload that image.");
      setPreviewUrl(null);
    } finally {
      setUploading(false);
      URL.revokeObjectURL(localUrl);
    }
  }

  const displaySrc = previewUrl ?? imageSrc(value);

  return (
    <div className="flex items-center gap-3">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-canvas">
        {displaySrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={displaySrc} alt="" className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-6 text-ink-faint" />
        )}
      </div>
      <div className="space-y-1.5">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = "";
          }}
        />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "Uploading…" : value ? "Change photo" : "Add photo"}
          </Button>
          {value && !uploading && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-ink-faint">{hint}</p>
      </div>
    </div>
  );
}
