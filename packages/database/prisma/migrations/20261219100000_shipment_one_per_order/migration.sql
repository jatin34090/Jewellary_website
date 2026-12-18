-- One Shiprocket shipment per order. A duplicate fails this migration, so check the table first.
CREATE UNIQUE INDEX "Shipment_orderId_provider_key" ON "Shipment"("orderId", "provider");
