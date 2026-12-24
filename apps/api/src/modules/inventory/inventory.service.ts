import { Inject, Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import type { AppPrismaClient, Prisma } from "@jewellery/database";

import { AuditService } from "../audit/audit.service";
import { PRISMA } from "../../prisma/prisma.module";
import type { AdjustInventoryDto } from "./dto/inventory.dto";

/** Stock for one variant. Stock belongs to the variant (colour), never to the product as a whole. */
export interface InventoryView {
  variantId: string;
  productId: string;
  quantityOnHand: number;
  quantityReserved: number;
  lowStockThreshold: number;
  updatedAt: Date;
}

const INVENTORY_WITH_PRODUCT = {
  variant: { select: { productId: true } },
} as const;

@Injectable()
export class InventoryService {
  constructor(
    @Inject(PRISMA) private readonly prisma: AppPrismaClient,
    private readonly audit: AuditService,
  ) {}

  /** The variant that single-variant clients act on: the product's live default variant. */
  async defaultVariantId(productId: string): Promise<string> {
    const variant = await this.prisma.productVariant.findFirst({
      where: { productId, isDefault: true, deletedAt: null },
      select: { id: true },
    });
    if (!variant) {
      throw new NotFoundException("Product has no default variant");
    }
    return variant.id;
  }

  /** Stock for one variant of a product. The variant must belong to that product. */
  async getForVariant(productId: string, variantId: string): Promise<InventoryView> {
    const row = await this.prisma.inventory.findFirst({
      where: { variantId, variant: { productId, deletedAt: null } },
      include: INVENTORY_WITH_PRODUCT,
    });
    if (!row) {
      throw new NotFoundException("Inventory record not found");
    }
    return toView(row);
  }

  /** Stock for every live variant of a product, in display order. */
  async listForProduct(productId: string): Promise<InventoryView[]> {
    const rows = await this.prisma.inventory.findMany({
      where: { variant: { productId, deletedAt: null } },
      include: INVENTORY_WITH_PRODUCT,
      orderBy: { variant: { sortOrder: "asc" } },
    });
    return rows.map(toView);
  }

  /**
   * Sets or adjusts stock for one variant inside a transaction, with the change written to the audit log.
   * Stock can never go negative, and it can never drop below the units held by pending orders.
   */
  async adjust(
    productId: string,
    variantId: string,
    input: AdjustInventoryDto,
    actorId: string,
  ): Promise<InventoryView> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventory.findFirst({
        where: { variantId, variant: { productId, deletedAt: null } },
      });
      if (!current) {
        throw new NotFoundException("Inventory record not found");
      }

      const nextOnHand =
        input.mode === "SET" ? input.quantity : current.quantityOnHand + input.quantity;

      if (nextOnHand < 0) {
        throw new BadRequestException("Stock cannot be negative");
      }
      if (nextOnHand < current.quantityReserved) {
        throw new BadRequestException(
          `Stock cannot be lower than the ${current.quantityReserved} unit(s) reserved by pending orders`,
        );
      }

      const updated = await tx.inventory.update({
        where: { variantId },
        data: { quantityOnHand: nextOnHand },
        include: INVENTORY_WITH_PRODUCT,
      });

      await this.audit.record(
        {
          actorId,
          // Recorded against the product, so the product's history shows every colour's stock changes.
          action: "inventory.adjusted",
          entityType: "Product",
          entityId: productId,
          changes: {
            variantId,
            mode: input.mode,
            requested: input.quantity,
            before: current.quantityOnHand,
            after: nextOnHand,
            reason: input.reason,
          } satisfies Prisma.InputJsonObject,
        },
        tx,
      );

      return toView(updated);
    });
  }
}

function toView(row: {
  variantId: string;
  quantityOnHand: number;
  quantityReserved: number;
  lowStockThreshold: number;
  updatedAt: Date;
  variant: { productId: string };
}): InventoryView {
  return {
    variantId: row.variantId,
    productId: row.variant.productId,
    quantityOnHand: row.quantityOnHand,
    quantityReserved: row.quantityReserved,
    lowStockThreshold: row.lowStockThreshold,
    updatedAt: row.updatedAt,
  };
}
