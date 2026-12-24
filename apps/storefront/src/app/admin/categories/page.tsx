"use client";

import Image from "next/image";
import { useEffect, useState, type SyntheticEvent } from "react";

import { Button, Field, Notice, SelectInput, TextInput } from "@/components/ui/form";
import { ApiError } from "@/lib/api/errors";
import { browserGet } from "@/lib/api/browser-client";
import type { CategoryNode } from "@/lib/api/types";
import { authorizedRequest } from "@/lib/session/session";
import { uploadMedia } from "@/lib/uploads/cloudinary-upload";

/** Category management. The tree is shown as the shopper sees it. Deleting is blocked while subcategories exist. */
export default function CategoriesPage() {
  const [tree, setTree] = useState<CategoryNode[] | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = () =>
    browserGet<CategoryNode[]>("/categories")
      .then(setTree)
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : "Could not load categories.");
      });

  useEffect(() => {
    void load();
  }, []);

  const flat = tree ? tree.flatMap((node) => [node, ...node.children]) : [];

  /** Uploads a photo to Cloudinary and returns its URL, showing progress through the busy key. */
  const uploadPhoto = async (key: string, file: File): Promise<string | null> => {
    setBusy(key);
    setError(null);
    try {
      const uploaded = await uploadMedia(file, "image", () => undefined);
      return uploaded.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "The photo could not be uploaded.");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const create = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (name.trim().length < 1) {
      setError("Enter a category name.");
      return;
    }
    try {
      await authorizedRequest("/admin/categories", {
        method: "POST",
        body: {
          name: name.trim(),
          parentId: parentId || undefined,
          imageUrl: imageUrl ?? undefined,
        },
      });
      setName("");
      setParentId("");
      setImageUrl(null);
      setMessage("Category added.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The category could not be added.");
    }
  };

  const setPhoto = async (node: CategoryNode, file: File) => {
    const url = await uploadPhoto(node.id, file);
    if (!url) return;
    setError(null);
    setMessage(null);
    try {
      await authorizedRequest(`/admin/categories/${node.id}`, {
        method: "PATCH",
        body: { imageUrl: url },
      });
      setMessage(`Photo saved for "${node.name}".`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The photo could not be saved.");
    }
  };

  const remove = async (node: CategoryNode) => {
    if (
      !window.confirm(`Delete "${node.name}"? Products stay in the store but lose this category.`)
    )
      return;
    setError(null);
    setMessage(null);
    try {
      await authorizedRequest(`/admin/categories/${node.id}`, { method: "DELETE" });
      setMessage(`"${node.name}" deleted.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The category could not be deleted.");
    }
  };

  return (
    <div className="grid gap-8">
      <header>
        <p className="text-xs tracking-[0.2em] text-gold-deep uppercase">Catalogue</p>
        <h1 className="mt-2 font-serif text-3xl text-brown">Categories</h1>
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {message ? <Notice tone="success">{message}</Notice> : null}

      <form
        onSubmit={(event) => void create(event)}
        noValidate
        className="grid gap-4 rounded-md border border-line bg-white p-6 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
      >
        <Field label="Category name" htmlFor="cat-name">
          <TextInput
            id="cat-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            maxLength={120}
            placeholder="For example: Gold Rings"
          />
        </Field>
        <Field label="Inside (optional)" htmlFor="cat-parent">
          <SelectInput
            id="cat-parent"
            value={parentId}
            onChange={(e) => {
              setParentId(e.target.value);
            }}
          >
            <option value="">Top level</option>
            {flat.map((node) => (
              <option key={node.id} value={node.id}>
                {node.name}
              </option>
            ))}
          </SelectInput>
        </Field>
        <PhotoPicker
          label="Photo (optional)"
          url={imageUrl}
          busy={busy === "new"}
          onFile={(file) => {
            void uploadPhoto("new", file).then((url) => {
              if (url) setImageUrl(url);
            });
          }}
          onClear={() => {
            setImageUrl(null);
          }}
        />
        <Button type="submit">Add category</Button>
      </form>

      <section className="rounded-md border border-line bg-white p-6">
        {tree === null ? (
          <p className="text-sm text-muted">Loading categories…</p>
        ) : tree.length === 0 ? (
          <p className="text-sm text-muted">No categories yet.</p>
        ) : (
          <ul className="grid gap-4">
            {tree.map((node) => (
              <CategoryBranch
                key={node.id}
                node={node}
                busyId={busy}
                onDelete={(node) => {
                  void remove(node);
                }}
                onPhoto={(node, file) => {
                  void setPhoto(node, file);
                }}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** A file picker for one category photo. The upload runs in uploadMedia, which signs it through the API. */
function PhotoPicker({
  label,
  url,
  busy,
  onFile,
  onClear,
}: {
  label: string;
  url: string | null;
  busy: boolean;
  onFile: (file: File) => void;
  onClear?: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs tracking-wide text-brown-soft uppercase">{label}</span>
      <div className="flex items-center gap-3">
        {url ? (
          <span className="relative block size-12 overflow-hidden bg-cream-deep">
            <Image src={url} alt="" fill sizes="48px" className="object-cover" />
          </span>
        ) : null}
        <label className="cursor-pointer text-sm text-brown underline-offset-4 hover:underline">
          {busy ? "Uploading…" : url ? "Replace" : "Upload"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onFile(file);
            }}
          />
        </label>
        {url && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="text-xs text-muted underline-offset-4 hover:underline"
          >
            Remove
          </button>
        ) : null}
      </div>
    </div>
  );
}

function CategoryBranch({
  node,
  busyId,
  onDelete,
  onPhoto,
  depth = 0,
}: {
  node: CategoryNode;
  busyId: string | null;
  onDelete: (node: CategoryNode) => void;
  onPhoto: (node: CategoryNode, file: File) => void;
  depth?: number;
}) {
  return (
    <li style={{ marginLeft: depth * 20 }}>
      <div className="flex items-center justify-between gap-4 rounded border border-line px-4 py-3">
        <div className="flex items-center gap-3">
          {node.imageUrl ? (
            <span className="relative block size-12 shrink-0 overflow-hidden bg-cream-deep">
              <Image src={node.imageUrl} alt="" fill sizes="48px" className="object-cover" />
            </span>
          ) : (
            <span className="block size-12 shrink-0 bg-cream-deep" aria-hidden="true" />
          )}
          <div>
            <p className="font-medium text-brown">{node.name}</p>
            <p className="text-xs text-muted">/{node.slug}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <PhotoPicker
            label=""
            url={null}
            busy={busyId === node.id}
            onFile={(file) => {
              onPhoto(node, file);
            }}
          />
          <Button
            variant="danger"
            className="px-3 py-1.5 text-xs"
            onClick={() => {
              onDelete(node);
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      {node.children.length > 0 ? (
        <ul className="mt-3 grid gap-3">
          {node.children.map((child) => (
            <CategoryBranch
              key={child.id}
              node={child}
              busyId={busyId}
              onDelete={onDelete}
              onPhoto={onPhoto}
              depth={depth + 1}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
