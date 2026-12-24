import { describe, expect, it } from "vitest";

import {
  addLine,
  adoptDefaultVariants,
  countItems,
  lineKey,
  MAX_BAG_LINES,
  MAX_LINE_QUANTITY,
  mergeBagLines,
  parseBag,
  removeLine,
  setLineQuantity,
  type BagLine,
} from "./bag";

const PRODUCT_ID = "0190f6a2-0000-7000-8000-000000000001";
const GOLD = "0190f6a2-0000-7000-8000-00000000000a";
const SILVER = "0190f6a2-0000-7000-8000-00000000000b";

const item = {
  variantId: GOLD,
  variantName: "Gold",
  slug: "aurora-ring",
  productId: PRODUCT_ID,
  name: "Aurora Ring",
  image: null,
};

describe("bag", () => {
  it("adds a new line and increments an existing one", () => {
    let lines: BagLine[] = addLine([], item);
    lines = addLine(lines, item, 2);
    expect(lines).toEqual([{ ...item, quantity: 3 }]);
  });

  it("keeps each colour of one product on its own line", () => {
    const silver = { ...item, variantId: SILVER, variantName: "Silver" };
    const lines = addLine(addLine([], item), silver);
    expect(lines.map((line) => line.variantName)).toEqual(["Gold", "Silver"]);
  });

  it("caps quantity per line", () => {
    const lines = addLine([], item, 99);
    expect(lines[0]?.quantity).toBe(MAX_LINE_QUANTITY);
  });

  it("does not add beyond the bag size limit", () => {
    let lines: BagLine[] = [];
    for (let i = 0; i < MAX_BAG_LINES + 5; i++) {
      lines = addLine(lines, { ...item, variantId: null, slug: `product-${i}` });
    }
    expect(lines).toHaveLength(MAX_BAG_LINES);
  });

  it("updates and removes lines by key", () => {
    const lines = addLine([], item);
    const key = lineKey(item);
    expect(setLineQuantity(lines, key, 4)[0]?.quantity).toBe(4);
    expect(removeLine(lines, key)).toEqual([]);
    expect(countItems(addLine(lines, item, 2))).toBe(3);
  });

  it("drops malformed, duplicate and out-of-range stored entries", () => {
    const parsed = parseBag([
      { ...item, quantity: 2 },
      { ...item, quantity: 5 }, // duplicate colour
      { ...item, variantId: SILVER, variantName: "Silver", quantity: 1 }, // other colour: kept
      { slug: "Bad Slug!", productId: PRODUCT_ID, name: "x", image: null, quantity: 1 },
      { ...item, slug: "orbit-band", productId: "not-a-uuid", quantity: 1 },
      { ...item, slug: "rings-2", quantity: 1.5 },
      "not an object",
    ]);
    expect(parsed).toEqual([
      { ...item, quantity: 2 },
      { ...item, variantId: SILVER, variantName: "Silver", quantity: 1 },
    ]);
  });

  it("keeps legacy lines without a colour", () => {
    const parsed = parseBag([
      { ...item, variantId: undefined, variantName: undefined, quantity: 1 },
    ]);
    expect(parsed).toEqual([{ ...item, variantId: null, variantName: null, quantity: 1 }]);
  });

  it("returns an empty bag for non-array storage content", () => {
    expect(parseBag({ hello: "world" })).toEqual([]);
    expect(parseBag(null)).toEqual([]);
  });
});

describe("adoptDefaultVariants", () => {
  it("gives a legacy line the default colour of its product", () => {
    const legacy: BagLine = { ...item, variantId: null, variantName: null, quantity: 1 };
    const adopted = adoptDefaultVariants(
      [legacy],
      new Map([[PRODUCT_ID, { id: GOLD, name: null }]]),
    );
    expect(adopted).toEqual([{ ...item, variantId: GOLD, variantName: null, quantity: 1 }]);
  });

  it("leaves lines alone when their product is not known yet", () => {
    const legacy: BagLine = { ...item, variantId: null, variantName: null, quantity: 1 };
    expect(adoptDefaultVariants([legacy], new Map())).toEqual([legacy]);
  });
});

describe("mergeBagLines", () => {
  const other = {
    ...item,
    variantId: SILVER,
    slug: "orbit-band",
    productId: "0190f6a2-0000-7000-8000-000000000002",
  };

  it("keeps each colour once and the larger quantity", () => {
    const merged = mergeBagLines([{ ...item, quantity: 2 }], [{ ...item, quantity: 5 }]);
    expect(merged).toEqual([{ ...item, quantity: 5 }]);
  });

  it("combines lines that only one side has, local first", () => {
    const merged = mergeBagLines([{ ...item, quantity: 1 }], [{ ...other, quantity: 3 }]);
    expect(merged.map((line) => line.slug)).toEqual([item.slug, other.slug]);
  });

  it("drops a legacy line when the server already holds that product", () => {
    const legacy: BagLine = { ...item, variantId: null, variantName: null, quantity: 1 };
    const merged = mergeBagLines([legacy], [{ ...item, quantity: 2 }]);
    expect(merged).toEqual([{ ...item, quantity: 2 }]);
  });

  it("never exceeds the bag size limit", () => {
    const remote = Array.from({ length: MAX_BAG_LINES + 5 }, (_, i) => ({
      ...item,
      variantId: null,
      quantity: 1,
      slug: `product-${i}`,
      productId: `0190f6a2-0000-7000-8000-${String(i).padStart(12, "0")}`,
    }));
    expect(mergeBagLines([], remote)).toHaveLength(MAX_BAG_LINES);
  });
});
