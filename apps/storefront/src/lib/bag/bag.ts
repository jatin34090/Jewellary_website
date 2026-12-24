import { createLocalStore } from "../storage/local-store";

/**
 * One line in the bag. A line is a colour (variant) of a product, so the same product can appear once per
 * colour. Lines saved before colours existed have no variantId; they are adopted to the default colour
 * once the product is loaded (see adoptDefaultVariants).
 */
export interface BagLine {
  variantId: string | null;
  /** The colour name, e.g. "Gold". Null for single-colour products. */
  variantName: string | null;
  slug: string;
  productId: string;
  name: string;
  image: string | null;
  quantity: number;
}

export const MAX_BAG_LINES = 30;
export const MAX_LINE_QUANTITY = 10;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Identifies a bag line. Colours are separate lines. A legacy line with no colour is keyed by its product
 * slug, so it still matches itself until it is adopted.
 */
export function lineKey(line: Pick<BagLine, "slug" | "variantId">): string {
  return line.variantId ?? `product:${line.slug}`;
}

/** Validates stored data. The bag only keeps identifiers and quantities. Prices are always fetched fresh. */
export function parseBag(raw: unknown): BagLine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const lines: BagLine[] = [];

  for (const entry of raw) {
    if (lines.length >= MAX_BAG_LINES) break;
    if (typeof entry !== "object" || entry === null) continue;
    const candidate = entry as Partial<BagLine>;
    const variantId =
      typeof candidate.variantId === "string" && UUID_PATTERN.test(candidate.variantId)
        ? candidate.variantId
        : null;
    if (
      typeof candidate.slug !== "string" ||
      !SLUG_PATTERN.test(candidate.slug) ||
      typeof candidate.productId !== "string" ||
      !UUID_PATTERN.test(candidate.productId) ||
      typeof candidate.name !== "string" ||
      typeof candidate.quantity !== "number" ||
      !Number.isInteger(candidate.quantity)
    ) {
      continue;
    }
    const line: BagLine = {
      variantId,
      variantName:
        typeof candidate.variantName === "string" ? candidate.variantName.slice(0, 100) : null,
      slug: candidate.slug,
      productId: candidate.productId,
      name: candidate.name.slice(0, 255),
      image: typeof candidate.image === "string" ? candidate.image : null,
      quantity: clampQuantity(candidate.quantity),
    };
    const key = lineKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  return lines;
}

export function clampQuantity(quantity: number): number {
  return Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.trunc(quantity)));
}

/** Adds a colour of a product, or increases its quantity when that colour is already in the bag. */
export function addLine(
  lines: BagLine[],
  item: Omit<BagLine, "quantity">,
  quantity = 1,
): BagLine[] {
  const key = lineKey(item);
  const existing = lines.find((line) => lineKey(line) === key);
  if (existing) {
    return lines.map((line) =>
      lineKey(line) === key ? { ...line, quantity: clampQuantity(line.quantity + quantity) } : line,
    );
  }
  if (lines.length >= MAX_BAG_LINES) return lines;
  return [...lines, { ...item, quantity: clampQuantity(quantity) }];
}

export function setLineQuantity(lines: BagLine[], key: string, quantity: number): BagLine[] {
  return lines.map((line) =>
    lineKey(line) === key ? { ...line, quantity: clampQuantity(quantity) } : line,
  );
}

export function removeLine(lines: BagLine[], key: string): BagLine[] {
  return lines.filter((line) => lineKey(line) !== key);
}

export function countItems(lines: BagLine[]): number {
  return lines.reduce((total, line) => total + line.quantity, 0);
}

/**
 * Gives legacy lines (no colour) the default colour of their product. `defaults` maps a product id to its
 * default variant. Lines whose product is not in the map are left alone and try again later.
 */
export function adoptDefaultVariants(
  lines: BagLine[],
  defaults: Map<string, { id: string; name: string | null }>,
): BagLine[] {
  const changed = lines.some((line) => !line.variantId && defaults.has(line.productId));
  if (!changed) return lines;
  const adopted = lines.map((line) => {
    const fallback = line.variantId ? undefined : defaults.get(line.productId);
    if (!fallback) return line;
    return { ...line, variantId: fallback.id, variantName: fallback.name };
  });
  // Two legacy lines can never share a colour, but an adopted line can meet a current one. Keep the first.
  return adopted.filter(
    (line, index) => adopted.findIndex((other) => lineKey(other) === lineKey(line)) === index,
  );
}

/** The colour a shopper picked. Single-colour products pass their default colour. */
export interface ColourChoice {
  id: string;
  name: string;
  isDefault: boolean;
}

/** The bag line for one colour of a product. */
export function bagItemFor(
  product: { id: string; slug: string; name: string; image: string | null },
  colour: ColourChoice,
): Omit<BagLine, "quantity"> {
  return {
    variantId: colour.id,
    variantName: colour.isDefault ? null : colour.name,
    slug: product.slug,
    productId: product.id,
    name: product.name,
    image: product.image,
  };
}

export const bagStore = createLocalStore<BagLine[]>({
  key: "vrinoor_bag",
  empty: [],
  parse: parseBag,
});

/**
 * Combines the browser's bag with the saved bag from the server. Each colour appears once, and the
 * larger quantity wins so the same piece is never counted twice across devices. A legacy line that only
 * names a product is dropped when the server already has that product in some colour.
 */
export function mergeBagLines(local: BagLine[], remote: BagLine[]): BagLine[] {
  // A product that has a colour line on either side makes its colour-less (legacy) lines redundant.
  const withColour = new Set(
    [...local, ...remote].flatMap((line) => (line.variantId ? [line.productId] : [])),
  );
  const candidates = [...local, ...remote].filter(
    (line) => line.variantId !== null || !withColour.has(line.productId),
  );
  const merged = new Map<string, BagLine>();
  for (const line of candidates) {
    const key = lineKey(line);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, line);
    } else if (line.quantity > existing.quantity) {
      merged.set(key, { ...existing, quantity: clampQuantity(line.quantity) });
    }
  }
  return [...merged.values()].slice(0, MAX_BAG_LINES);
}
