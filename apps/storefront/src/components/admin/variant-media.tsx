"use client";

import { useState } from "react";

import { Notice } from "@/components/ui/form";
import { ApiError } from "@/lib/api/errors";
import { cloudinarySized } from "@/lib/uploads/cloudinary-url";
import { uploadMedia, validateMediaFile } from "@/lib/uploads/cloudinary-upload";
import { authorizedRequest } from "@/lib/session/session";
import type { AdminProduct, AdminVariant } from "./types";
import { videoPoster } from "./types";

/**
 * Photos and video for one colour. A colour either shows the product's media (shared by every colour) or
 * its own. Files upload straight to Cloudinary; the API then records them against this colour.
 */
export function VariantMedia({
  product,
  variant,
  disabled,
  onChange,
  onError,
}: {
  product: AdminProduct;
  variant: AdminVariant;
  disabled?: boolean;
  onChange: (next: AdminProduct) => void;
  onError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const base = `/admin/products/${product.id}/variants/${variant.id}`;

  /** Runs one change, then shows the product as the server now has it. */
  const run = async (action: () => Promise<void>, success: string) => {
    onError(null);
    setNotice(null);
    setBusy(true);
    try {
      await action();
      onChange(await authorizedRequest<AdminProduct>(`/admin/products/${product.id}`));
      setNotice(success);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "The change could not be saved.");
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };

  const setMode = (useOwnMedia: boolean) =>
    run(
      async () => {
        const next = await authorizedRequest<AdminProduct>(
          `/admin/products/${product.id}/variants/${variant.id}`,
          {
            method: "PATCH",
            body: { useOwnMedia },
          },
        );
        onChange(next);
      },
      useOwnMedia
        ? "This colour now shows its own photos and video."
        : "This colour now shares the product's photos and video.",
    );

  /** Uploads the chosen photos one after another. The first photo of a colour with none becomes its main one. */
  const addPhotos = (files: File[]) =>
    run(async () => {
      for (const file of files) {
        const problem = validateMediaFile(file, "image");
        if (problem) throw new Error(problem);
      }
      for (const [i, file] of files.entries()) {
        const label =
          files.length > 1 ? `Uploading photo ${i + 1} of ${files.length}` : "Uploading photo";
        setProgress(`${label} 0%`);
        const uploaded = await uploadMedia(file, "image", (percent) => {
          setProgress(`${label} ${percent}%`);
        });
        const next = await authorizedRequest<AdminProduct>(`${base}/images`, {
          method: "POST",
          body: {
            url: uploaded.url,
            publicId: uploaded.publicId,
            isPrimary: i === 0 && variant.images.length === 0,
          },
        });
        onChange(next);
      }
    }, "Photos added.");

  const removePhoto = (imageId: string) =>
    run(async () => {
      await authorizedRequest(`${base}/images/${imageId}`, { method: "DELETE" });
    }, "Photo removed.");

  const addVideo = (file: File) =>
    run(async () => {
      const problem = validateMediaFile(file, "video");
      if (problem) throw new Error(problem);
      setProgress("Uploading video 0%");
      const uploaded = await uploadMedia(file, "video", (percent) => {
        setProgress(`Uploading video ${percent}%`);
      });
      const next = await authorizedRequest<AdminProduct>(`${base}/video`, {
        method: "PUT",
        body: { url: uploaded.url, publicId: uploaded.publicId },
      });
      onChange(next);
    }, "Video saved.");

  const removeVideo = () =>
    run(async () => {
      await authorizedRequest(`${base}/video`, { method: "DELETE" });
    }, "Video removed.");

  const off = disabled || busy;
  const poster = variant.videoUrl ? videoPoster(variant.videoUrl) : null;

  return (
    <div className="mt-4 grid gap-4 rounded border border-line bg-white p-4">
      <div>
        <p className="text-sm font-medium text-brown">Photos and video for this colour</p>
        <fieldset className="mt-2 grid gap-2 text-sm text-brown" disabled={off}>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={`media-mode-${variant.id}`}
              checked={!variant.useOwnMedia}
              onChange={() => {
                if (variant.useOwnMedia) void setMode(false);
              }}
              className="mt-1"
            />
            <span>
              Use the product's photos and video
              <span className="block text-xs text-muted">
                Shared by every colour of this product ({product.images.length} photo
                {product.images.length === 1 ? "" : "s"}
                {product.videoUrl ? " and a video" : ""}).
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={`media-mode-${variant.id}`}
              checked={variant.useOwnMedia}
              onChange={() => {
                if (!variant.useOwnMedia) void setMode(true);
              }}
              className="mt-1"
            />
            <span>
              Use this colour's own photos and video
              <span className="block text-xs text-muted">
                Shoppers see these when this colour is selected.
              </span>
            </span>
          </label>
        </fieldset>
      </div>

      {variant.useOwnMedia ? (
        <div className="grid gap-4">
          <div>
            <p className="text-xs tracking-[0.15em] text-muted uppercase">Photos</p>
            {variant.images.length === 0 ? (
              <p className="mt-2 text-xs text-muted">
                No photos yet. Until you add some, shoppers see the product's photos.
              </p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-3">
                {variant.images.map((image) => (
                  <li key={image.id} className="grid w-24 gap-1 text-xs text-brown">
                    <img
                      src={cloudinarySized(image.url, 96)}
                      alt={image.altText ?? `${variant.name} photo`}
                      className="size-24 rounded object-cover"
                    />
                    {image.isPrimary ? <span className="text-muted">Main photo</span> : null}
                    <button
                      type="button"
                      disabled={off}
                      onClick={() => void removePhoto(image.id)}
                      className="text-left text-muted underline underline-offset-4 disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="mt-3 inline-flex cursor-pointer items-center rounded border border-brown px-3 py-2 text-xs font-medium tracking-wide text-brown uppercase hover:bg-brown hover:text-cream">
              Add photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                className="sr-only"
                disabled={off}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length > 0) void addPhotos(files);
                }}
              />
            </label>
          </div>

          <div>
            <p className="text-xs tracking-[0.15em] text-muted uppercase">Video</p>
            {variant.videoUrl ? (
              <div className="mt-2 grid gap-2">
                <video
                  controls
                  preload="metadata"
                  poster={poster ?? undefined}
                  src={variant.videoUrl}
                  className="aspect-video w-full max-w-sm rounded bg-sand"
                />
                <button
                  type="button"
                  disabled={off}
                  onClick={() => void removeVideo()}
                  className="w-fit text-left text-xs text-muted underline underline-offset-4 disabled:opacity-50"
                >
                  Remove video
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted">No video for this colour.</p>
            )}
            <label className="mt-3 inline-flex cursor-pointer items-center rounded border border-brown px-3 py-2 text-xs font-medium tracking-wide text-brown uppercase hover:bg-brown hover:text-cream">
              {variant.videoUrl ? "Replace video" : "Upload video"}
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                className="sr-only"
                disabled={off}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void addVideo(file);
                }}
              />
            </label>
          </div>
        </div>
      ) : null}

      {progress ? <p className="text-xs text-muted">{progress}</p> : null}
      {notice ? <Notice tone="success">{notice}</Notice> : null}
    </div>
  );
}
