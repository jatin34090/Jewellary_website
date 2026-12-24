-- Product variants (colour options). A variant is the unit of stock, price and sale.
-- Every product gets exactly one default variant here, so existing single-variant products keep working.

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "swatchHex" VARCHAR(7),
    "swatchImageUrl" VARCHAR(500),
    "priceOverride" DECIMAL(12,2),
    "compareAtPrice" DECIMAL(12,2),
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_sku_key" ON "ProductVariant"("sku");
CREATE INDEX "ProductVariant_productId_deletedAt_idx" ON "ProductVariant"("productId", "deletedAt");
-- At most one live default variant per product.
CREATE UNIQUE INDEX "ProductVariant_one_default_per_product" ON "ProductVariant"("productId") WHERE "isDefault" = true AND "deletedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK constraints
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_price_override_non_negative"
  CHECK ("priceOverride" IS NULL OR "priceOverride" >= 0);

-- Back-fill: one default variant per existing product. SKU and name are copied from the product.
INSERT INTO "ProductVariant" ("id", "productId", "sku", "name", "isDefault", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."id", p."sku", 'Default', true, 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" p;

-- Inventory moves from product to variant.
ALTER TABLE "Inventory" ADD COLUMN "variantId" UUID;
UPDATE "Inventory" i
SET "variantId" = v."id"
FROM "ProductVariant" v
WHERE v."productId" = i."productId" AND v."isDefault" = true;
ALTER TABLE "Inventory" ALTER COLUMN "variantId" SET NOT NULL;

CREATE UNIQUE INDEX "Inventory_variantId_key" ON "Inventory"("variantId");
ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Inventory" DROP CONSTRAINT "Inventory_productId_fkey";
DROP INDEX "Inventory_productId_key";
ALTER TABLE "Inventory" DROP COLUMN "productId";

-- OrderItem: each line records the variant it was bought as. Old lines point at the default variant.
ALTER TABLE "OrderItem" ADD COLUMN "variantId" UUID;
ALTER TABLE "OrderItem" ADD COLUMN "variantName" VARCHAR(100);
UPDATE "OrderItem" oi
SET "variantId" = v."id"
FROM "ProductVariant" v
WHERE v."productId" = oi."productId" AND v."isDefault" = true;

CREATE INDEX "OrderItem_variantId_idx" ON "OrderItem"("variantId");
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CartItem: saved bag lines are per variant now.
ALTER TABLE "CartItem" ADD COLUMN "variantId" UUID;
UPDATE "CartItem" ci
SET "variantId" = v."id"
FROM "ProductVariant" v
WHERE v."productId" = ci."productId" AND v."isDefault" = true;
ALTER TABLE "CartItem" ALTER COLUMN "variantId" SET NOT NULL;

DROP INDEX "CartItem_cartId_productId_key";
CREATE UNIQUE INDEX "CartItem_cartId_variantId_key" ON "CartItem"("cartId", "variantId");
CREATE INDEX "CartItem_variantId_idx" ON "CartItem"("variantId");
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
