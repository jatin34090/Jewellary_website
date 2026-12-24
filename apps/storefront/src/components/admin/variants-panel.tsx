"use client";

import Image from "next/image";
import { useState, type SyntheticEvent } from "react";

import { Button, Field, Notice, SelectInput, TextInput } from "@/components/ui/form";
import { ApiError } from "@/lib/api/errors";
import { uploadMedia, validateMediaFile } from "@/lib/uploads/cloudinary-upload";
import { authorizedRequest } from "@/lib/session/session";
import type { AdminProduct, AdminVariant } from "./types";
import { VariantMedia } from "./variant-media";

const HEX = /^#[0-9A-Fa-f]{6}$/;
const MONEY = /^\d{1,8}(\.\d{1,2})?$/;
const SKU = /^[A-Z0-9][A-Z0-9-]{1,62}[A-Z0-9]$/;

const STATUS_LABEL = {
  IN_STOCK: "In stock",
  LOW_STOCK: "Low stock",
  OUT_OF_STOCK: "Out of stock",
} as const;

/**
 * The colours (variants) of a product. Each colour has its own swatch, price, stock and on/off switch.
 * Every change is recorded in the audit log on the server. A product with one colour is edited the same way.
 */
export function VariantsPanel({
  product,
  onChange,
}: {
  product: AdminProduct;
  onChange: (next: AdminProduct) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [stockId, setStockId] = useState<string | null>(null);

  const liveCount = product.variants.filter((variant) => variant.isActive).length;

  /** Runs one change, then shows the product as the server now has it. */
  const run = async (action: () => Promise<void>, success: string): Promise<void> => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      onChange(await authorizedRequest<AdminProduct>(`/admin/products/${product.id}`));
      setMessage(success);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The change could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="colours-heading"
      className="grid gap-6 rounded-md border border-line bg-white p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="colours-heading" className="font-serif text-xl text-brown">
            Colours and stock
          </h2>
          <p className="mt-1 text-xs text-muted">
            Each colour is sold and stocked separately. A product with one colour sells as
            “Default”, which shoppers do not see as a choice.
          </p>
        </div>
        {!adding ? (
          <Button
            variant="secondary"
            onClick={() => {
              setAdding(true);
              setEditingId(null);
              setStockId(null);
            }}
          >
            Add colour
          </Button>
        ) : null}
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {message ? <Notice tone="success">{message}</Notice> : null}

      <ul className="divide-y divide-line border-y border-line">
        {product.variants.map((variant) => (
          <li key={variant.id} className="grid gap-4 py-4">
            <VariantRow variant={variant} />
            <div className="flex flex-wrap gap-2 text-xs">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEditingId(editingId === variant.id ? null : variant.id);
                  setStockId(null);
                  setAdding(false);
                }}
              >
                {editingId === variant.id ? "Close" : "Edit"}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setStockId(stockId === variant.id ? null : variant.id);
                  setEditingId(null);
                  setAdding(false);
                }}
              >
                {stockId === variant.id ? "Close stock" : "Stock"}
              </Button>
              {!variant.isDefault && variant.isActive ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await authorizedRequest(
                        `/admin/products/${product.id}/variants/${variant.id}`,
                        { method: "PATCH", body: { isDefault: true } },
                      );
                    }, `${variant.name} is now the default colour.`)
                  }
                >
                  Make default
                </Button>
              ) : null}
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await authorizedRequest(
                        `/admin/products/${product.id}/variants/${variant.id}`,
                        {
                          method: "PATCH",
                          body: { isActive: !variant.isActive },
                        },
                      );
                    },
                    variant.isActive
                      ? `${variant.name} is switched off.`
                      : `${variant.name} is on sale again.`,
                  )
                }
              >
                {variant.isActive ? "Switch off" : "Switch on"}
              </Button>
              {liveCount > 1 || !variant.isActive ? (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Remove ${variant.name}? Past orders keep it.`)) return;
                    void run(async () => {
                      await authorizedRequest(
                        `/admin/products/${product.id}/variants/${variant.id}`,
                        {
                          method: "DELETE",
                        },
                      );
                    }, `${variant.name} has been removed.`);
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </div>

            {editingId === variant.id ? (
              <VariantForm
                key={`edit-${variant.id}`}
                productId={product.id}
                variant={variant}
                disabled={busy}
                onDone={(text) => {
                  setEditingId(null);
                  setMessage(text);
                  void authorizedRequest<AdminProduct>(`/admin/products/${product.id}`).then(
                    onChange,
                  );
                }}
                onError={setError}
              />
            ) : null}
            {editingId === variant.id ? (
              <VariantMedia
                key={`media-${variant.id}`}
                product={product}
                variant={variant}
                disabled={busy}
                onChange={onChange}
                onError={setError}
              />
            ) : null}
            {stockId === variant.id ? (
              <StockForm
                key={`stock-${variant.id}`}
                productId={product.id}
                variant={variant}
                onDone={(text) => {
                  setStockId(null);
                  setMessage(text);
                  void authorizedRequest<AdminProduct>(`/admin/products/${product.id}`).then(
                    onChange,
                  );
                }}
                onError={setError}
              />
            ) : null}
          </li>
        ))}
      </ul>

      {adding ? (
        <VariantForm
          key="add"
          productId={product.id}
          variant={null}
          onDone={(text) => {
            setAdding(false);
            setMessage(text);
            void authorizedRequest<AdminProduct>(`/admin/products/${product.id}`).then(onChange);
          }}
          onCancel={() => {
            setAdding(false);
          }}
          onError={setError}
        />
      ) : null}
    </section>
  );
}

function VariantRow({ variant }: { variant: AdminVariant }) {
  const inv = variant.inventory;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span
        aria-hidden="true"
        className="relative size-10 shrink-0 overflow-hidden rounded-full bg-sand ring-1 ring-line"
        style={
          variant.swatchImageUrl ? undefined : { backgroundColor: variant.swatchHex ?? "#d6cfc4" }
        }
      >
        {variant.swatchImageUrl ? (
          <Image src={variant.swatchImageUrl} alt="" fill sizes="40px" className="object-cover" />
        ) : null}
      </span>
      <div className="min-w-[10rem] flex-1">
        <p className="font-medium text-brown">
          {variant.name}
          {variant.isDefault ? (
            <span className="ml-2 rounded bg-cream-deep px-2 py-0.5 text-[11px] text-brown-soft">
              Default
            </span>
          ) : null}
          {!variant.isActive ? (
            <span className="ml-2 rounded bg-sand px-2 py-0.5 text-[11px] text-muted">Off</span>
          ) : null}
        </p>
        <p className="text-xs text-muted">
          {variant.sku} · {variant.price}
          {variant.priceOverride ? " (own price)" : ""}
        </p>
      </div>
      <div className="text-xs text-brown-soft">
        {inv ? (
          <>
            <span>
              {inv.quantityOnHand - inv.quantityReserved} sellable · {inv.quantityOnHand} on hand ·{" "}
              {inv.quantityReserved} reserved
            </span>
            <span className="ml-2 text-muted">{STATUS_LABEL[inv.availability]}</span>
          </>
        ) : (
          "No stock record"
        )}
      </div>
    </div>
  );
}

/** Add a colour, or edit one. Blank optional fields are sent as null, which clears them. */
function VariantForm({
  productId,
  variant,
  disabled = false,
  onDone,
  onCancel,
  onError,
}: {
  productId: string;
  variant: AdminVariant | null;
  disabled?: boolean;
  onDone: (message: string) => void;
  onCancel?: () => void;
  onError: (message: string | null) => void;
}) {
  const [name, setName] = useState(variant?.name ?? "");
  const [sku, setSku] = useState(variant?.sku ?? "");
  const [swatchHex, setSwatchHex] = useState(variant?.swatchHex ?? "");
  const [swatchImageUrl, setSwatchImageUrl] = useState(variant?.swatchImageUrl ?? "");
  const [priceOverride, setPriceOverride] = useState(variant?.priceOverride ?? "");
  const [compareAtPrice, setCompareAtPrice] = useState(variant?.compareAtPrice ?? "");
  const [initialStock, setInitialStock] = useState("0");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [isActive, setIsActive] = useState(variant?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [swatchUploading, setSwatchUploading] = useState<number | null>(null);

  /** Uploads a swatch photo straight to Cloudinary and fills in its URL. */
  const uploadSwatch = async (file: File) => {
    setLocalError(null);
    const problem = validateMediaFile(file, "image");
    if (problem) {
      setLocalError(problem);
      return;
    }
    setSwatchUploading(0);
    try {
      const uploaded = await uploadMedia(file, "image", (percent) => {
        setSwatchUploading(percent);
      });
      setSwatchImageUrl(uploaded.url);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "The photo did not upload. Try again.");
    } finally {
      setSwatchUploading(null);
    }
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    onError(null);
    setLocalError(null);
    if (name.trim().length < 1 || name.trim().length > 100) {
      setLocalError("Give the colour a name, for example Gold.");
      return;
    }
    if (!variant && !SKU.test(sku.trim().toUpperCase())) {
      setLocalError("Enter a SKU of 3 to 64 letters, digits or hyphens.");
      return;
    }
    if (swatchHex && !HEX.test(swatchHex)) {
      setLocalError("The swatch colour must be a hex value such as #C9A227.");
      return;
    }
    if (priceOverride && !MONEY.test(priceOverride)) {
      setLocalError("Enter the price for this colour, or leave it blank to use the product price.");
      return;
    }
    if (compareAtPrice && !MONEY.test(compareAtPrice)) {
      setLocalError("Enter the struck-through price, or leave it blank.");
      return;
    }

    const common = {
      name: name.trim(),
      swatchHex: swatchHex || null,
      swatchImageUrl: swatchImageUrl.trim() || null,
      priceOverride: priceOverride || null,
      compareAtPrice: compareAtPrice || null,
    };
    setSaving(true);
    try {
      if (variant) {
        await authorizedRequest(`/admin/products/${productId}/variants/${variant.id}`, {
          method: "PATCH",
          body: { ...common, sku: sku.trim().toUpperCase(), isActive },
        });
        onDone(`${name.trim()} has been saved.`);
      } else {
        await authorizedRequest(`/admin/products/${productId}/variants`, {
          method: "POST",
          body: {
            ...common,
            sku: sku.trim().toUpperCase(),
            initialStock: Number(initialStock) || 0,
            lowStockThreshold: Number(lowStockThreshold) || 0,
          },
        });
        onDone(`${name.trim()} has been added.`);
      }
    } catch (err) {
      const text = err instanceof ApiError ? err.message : "The colour could not be saved.";
      setLocalError(text);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="grid gap-4 rounded border border-line bg-cream p-4 sm:grid-cols-2"
    >
      {localError ? (
        <div className="sm:col-span-2">
          <Notice tone="error">{localError}</Notice>
        </div>
      ) : null}
      <Field label="Colour name" htmlFor={`v-name-${variant?.id ?? "new"}`}>
        <TextInput
          id={`v-name-${variant?.id ?? "new"}`}
          value={name}
          maxLength={100}
          onChange={(e) => {
            setName(e.target.value);
          }}
          placeholder="Gold"
        />
      </Field>
      <Field label="SKU" htmlFor={`v-sku-${variant?.id ?? "new"}`}>
        <TextInput
          id={`v-sku-${variant?.id ?? "new"}`}
          value={sku}
          maxLength={64}
          onChange={(e) => {
            setSku(e.target.value);
          }}
          placeholder="RG-ROSE-001-GLD"
        />
      </Field>
      <Field label="Swatch colour" htmlFor={`v-hex-${variant?.id ?? "new"}`}>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Pick a swatch colour"
            value={HEX.test(swatchHex) ? swatchHex : "#d6cfc4"}
            onChange={(e) => {
              setSwatchHex(e.target.value.toUpperCase());
            }}
            className="h-10 w-12 cursor-pointer rounded border border-line bg-white p-1"
          />
          <TextInput
            id={`v-hex-${variant?.id ?? "new"}`}
            value={swatchHex}
            maxLength={7}
            onChange={(e) => {
              setSwatchHex(e.target.value);
            }}
            placeholder="#C9A227"
          />
        </div>
      </Field>
      <Field label="Swatch image URL (optional)" htmlFor={`v-img-${variant?.id ?? "new"}`}>
        <TextInput
          id={`v-img-${variant?.id ?? "new"}`}
          value={swatchImageUrl}
          maxLength={500}
          onChange={(e) => {
            setSwatchImageUrl(e.target.value);
          }}
          placeholder="https://res.cloudinary.com/…"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded border border-brown px-3 py-2 text-xs font-medium tracking-wide text-brown uppercase hover:bg-brown hover:text-cream">
            {swatchUploading === null ? "Upload swatch photo" : `Uploading ${swatchUploading}%`}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              className="sr-only"
              disabled={swatchUploading !== null || disabled}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void uploadSwatch(file);
              }}
            />
          </label>
          {swatchImageUrl ? (
            <button
              type="button"
              className="text-xs text-muted underline underline-offset-4"
              onClick={() => {
                setSwatchImageUrl("");
              }}
            >
              Remove swatch photo
            </button>
          ) : null}
        </div>
      </Field>
      <Field
        label="Price for this colour (blank = product price)"
        htmlFor={`v-price-${variant?.id ?? "new"}`}
      >
        <TextInput
          id={`v-price-${variant?.id ?? "new"}`}
          value={priceOverride}
          inputMode="decimal"
          onChange={(e) => {
            setPriceOverride(e.target.value);
          }}
          placeholder="e.g. 13499.00"
        />
      </Field>
      <Field label="Struck-through price (optional)" htmlFor={`v-cmp-${variant?.id ?? "new"}`}>
        <TextInput
          id={`v-cmp-${variant?.id ?? "new"}`}
          value={compareAtPrice}
          inputMode="decimal"
          onChange={(e) => {
            setCompareAtPrice(e.target.value);
          }}
          placeholder="e.g. 15999.00"
        />
      </Field>
      {variant ? (
        <Field label="Status" htmlFor={`v-active-${variant.id}`}>
          <SelectInput
            id={`v-active-${variant.id}`}
            value={isActive ? "on" : "off"}
            onChange={(e) => {
              setIsActive(e.target.value === "on");
            }}
          >
            <option value="on">On sale</option>
            <option value="off">Switched off (hidden from shoppers)</option>
          </SelectInput>
        </Field>
      ) : (
        <>
          <Field label="Opening stock" htmlFor="v-stock-new">
            <TextInput
              id="v-stock-new"
              value={initialStock}
              inputMode="numeric"
              onChange={(e) => {
                setInitialStock(e.target.value);
              }}
            />
          </Field>
          <Field label="Low-stock alert at" htmlFor="v-low-new">
            <TextInput
              id="v-low-new"
              value={lowStockThreshold}
              inputMode="numeric"
              onChange={(e) => {
                setLowStockThreshold(e.target.value);
              }}
            />
          </Field>
        </>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={saving || disabled}>
          {saving ? "Saving…" : variant ? "Save colour" : "Add colour"}
        </Button>
        {onCancel ? (
          <Button variant="secondary" type="button" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Set or adjust the stock of one colour. The server refuses to drop below units reserved by pending orders. */
function StockForm({
  productId,
  variant,
  onDone,
  onError,
}: {
  productId: string;
  variant: AdminVariant;
  onDone: (message: string) => void;
  onError: (message: string | null) => void;
}) {
  const [mode, setMode] = useState<"SET" | "ADJUST">("ADJUST");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    onError(null);
    setLocalError(null);
    const amount = Number(quantity);
    if (!Number.isInteger(amount) || (mode === "SET" && amount < 0)) {
      setLocalError(
        mode === "SET"
          ? "Enter the new stock level (0 or more)."
          : "Enter a whole number to add or remove.",
      );
      return;
    }
    if (reason.trim().length < 3) {
      setLocalError("Add a short reason, for example 'Restock from supplier'.");
      return;
    }
    setSaving(true);
    try {
      await authorizedRequest(`/admin/products/${productId}/variants/${variant.id}/inventory`, {
        method: "PATCH",
        body: { mode, quantity: amount, reason: reason.trim() },
      });
      onDone(`Stock for ${variant.name} has been updated.`);
    } catch (err) {
      setLocalError(err instanceof ApiError ? err.message : "Stock could not be updated.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="grid gap-4 rounded border border-line bg-cream p-4 sm:grid-cols-[180px_160px_1fr_auto] sm:items-end"
    >
      {localError ? (
        <div className="sm:col-span-4">
          <Notice tone="error">{localError}</Notice>
        </div>
      ) : null}
      <Field label="Change" htmlFor={`s-mode-${variant.id}`}>
        <SelectInput
          id={`s-mode-${variant.id}`}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as "SET" | "ADJUST");
          }}
        >
          <option value="ADJUST">Add or remove</option>
          <option value="SET">Set to exact amount</option>
        </SelectInput>
      </Field>
      <Field
        label={mode === "SET" ? "New on-hand" : "Units (+ or −)"}
        htmlFor={`s-qty-${variant.id}`}
      >
        <TextInput
          id={`s-qty-${variant.id}`}
          value={quantity}
          inputMode="numeric"
          onChange={(e) => {
            setQuantity(e.target.value);
          }}
          placeholder={mode === "SET" ? "e.g. 12" : "e.g. -2 or 5"}
        />
      </Field>
      <Field label="Reason" htmlFor={`s-reason-${variant.id}`}>
        <TextInput
          id={`s-reason-${variant.id}`}
          value={reason}
          maxLength={200}
          onChange={(e) => {
            setReason(e.target.value);
          }}
          placeholder="Restock, damage, recount…"
        />
      </Field>
      <Button type="submit" disabled={saving}>
        {saving ? "Saving…" : "Update stock"}
      </Button>
    </form>
  );
}
