import { Inject, Injectable } from "@nestjs/common";
import {
  Prisma,
  type AppPrismaClient,
  type Coupon,
  type Inventory,
  type Product,
  type ProductVariant,
} from "@jewellery/database";

import { money, ZERO } from "../../common/money";
import { PRISMA } from "../../prisma/prisma.module";
import { CouponsService } from "../coupons/coupons.service";
import { stockStatus, type StockStatus } from "../inventory/stock-status";
import { StoreSettingsService } from "../settings/store-settings.service";

export interface CartItemInput {
  productId: string;
  /** The colour being bought. Absent means the product's default variant. */
  variantId?: string;
  quantity: number;
}

export type VariantWithInventory = ProductVariant & { inventory: Inventory | null };

export interface PricedLine {
  product: Product;
  variant: VariantWithInventory;
  quantity: number;
  unitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  availability: StockStatus;
}

export interface PricingIssue {
  productId: string;
  /** The variant the issue is about. Null when the product itself is unavailable. */
  variantId: string | null;
  code: "UNAVAILABLE" | "INSUFFICIENT_STOCK";
  message: string;
}

/** Totals are always computed here, from database prices. Client-supplied prices are ignored. */
export interface PricedCart {
  lines: PricedLine[];
  issues: PricingIssue[];
  subtotal: Prisma.Decimal;
  coupon: Coupon | null;
  couponCode: string | null;
  couponError: string | null;
  discount: Prisma.Decimal;
  shipping: Prisma.Decimal;
  tax: Prisma.Decimal;
  total: Prisma.Decimal;
  canCheckout: boolean;
}

/** Live variants with the default first, then by display order. */
const VARIANT_ORDER: Prisma.ProductVariantOrderByWithRelationInput[] = [
  { isDefault: "desc" },
  { sortOrder: "asc" },
  { createdAt: "asc" },
];

/** A variant's price is its override when set, otherwise the product price. */
export function effectiveUnitPrice(
  product: Pick<Product, "price">,
  variant: Pick<ProductVariant, "priceOverride">,
): Prisma.Decimal {
  return variant.priceOverride ?? product.price;
}

/**
 * Picks the variant a line refers to. A named variant must be live and active. Without one, the default
 * is used, falling back to the first active variant when the default is switched off.
 */
export function resolveVariant<
  T extends Pick<ProductVariant, "id" | "isDefault" | "isActive" | "deletedAt">,
>(variants: T[], variantId?: string): T | null {
  const live = variants.filter((variant) => variant.deletedAt === null && variant.isActive);
  if (variantId) return live.find((variant) => variant.id === variantId) ?? null;
  return live.find((variant) => variant.isDefault) ?? live[0] ?? null;
}

/** Product name, with the colour when the product is not single-variant. */
export function lineLabel(
  product: Product,
  variant: Pick<ProductVariant, "name" | "isDefault">,
): string {
  return variant.isDefault ? product.name : `${product.name} (${variant.name})`;
}

@Injectable()
export class PricingService {
  constructor(
    @Inject(PRISMA) private readonly prisma: AppPrismaClient,
    private readonly coupons: CouponsService,
    private readonly settings: StoreSettingsService,
  ) {}

  async price(items: CartItemInput[], couponCode?: string, now = new Date()): Promise<PricedCart> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: items.map((item) => item.productId) } },
      include: { variants: { include: { inventory: true }, orderBy: VARIANT_ORDER } },
    });
    const byId = new Map(products.map((product) => [product.id, product]));

    const lines: PricedLine[] = [];
    const issues: PricingIssue[] = [];

    for (const item of items) {
      const product = byId.get(item.productId);
      if (!product || product.status !== "ACTIVE" || product.deletedAt !== null) {
        issues.push({
          productId: item.productId,
          variantId: item.variantId ?? null,
          code: "UNAVAILABLE",
          message: "This piece is no longer available",
        });
        continue;
      }

      const variant = resolveVariant(product.variants, item.variantId);
      if (!variant) {
        issues.push({
          productId: item.productId,
          variantId: item.variantId ?? null,
          code: "UNAVAILABLE",
          message: `This option of ${product.name} is no longer available`,
        });
        continue;
      }

      const inventory = variant.inventory;
      const sellable = inventory ? inventory.quantityOnHand - inventory.quantityReserved : 0;
      if (sellable < item.quantity) {
        issues.push({
          productId: item.productId,
          variantId: variant.id,
          code: "INSUFFICIENT_STOCK",
          message: `Not enough stock for ${lineLabel(product, variant)} in this quantity`,
        });
      }

      const unitPrice = money(effectiveUnitPrice(product, variant));
      lines.push({
        product,
        variant,
        quantity: item.quantity,
        unitPrice,
        lineTotal: money(unitPrice.mul(item.quantity)),
        availability: inventory ? stockStatus(inventory) : "OUT_OF_STOCK",
      });
    }

    // Totals include only lines that can be bought. The caller refuses checkout while issues exist.
    const sellableLines = lines.filter(
      (line) => !issues.some((issue) => issue.variantId === line.variant.id),
    );
    const subtotal = sellableLines.reduce((sum, line) => sum.plus(line.lineTotal), ZERO);

    let coupon: Coupon | null = null;
    let couponError: string | null = null;
    let discount = ZERO;
    const normalisedCode = couponCode?.trim().toUpperCase() || null;

    if (normalisedCode) {
      const check = await this.coupons.check(normalisedCode, subtotal, now);
      coupon = check.coupon;
      couponError = check.error;
      if (coupon) discount = CouponsService.discountFor(coupon, subtotal);
    }

    const rules = await this.settings.checkoutRules();
    const shipping =
      subtotal.isZero() ||
      (rules.freeShippingAbove !== null && subtotal.gte(rules.freeShippingAbove))
        ? ZERO
        : rules.flatShipping;
    const tax = money(subtotal.minus(discount).mul(rules.taxPercent).div(100));
    const total = money(subtotal.minus(discount).plus(shipping).plus(tax));

    return {
      lines,
      issues,
      subtotal: money(subtotal),
      coupon,
      couponCode: normalisedCode,
      couponError,
      discount,
      shipping: money(shipping),
      tax,
      total,
      canCheckout: lines.length > 0 && issues.length === 0 && couponError === null,
    };
  }
}
