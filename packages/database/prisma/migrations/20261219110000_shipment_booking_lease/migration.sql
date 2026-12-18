-- Lease held by one booking attempt. Set when an attempt claims the shipment, cleared when it ends.
ALTER TABLE "Shipment" ADD COLUMN "bookingLeaseUntil" TIMESTAMP(3);
