ALTER TABLE "Player" ADD COLUMN "rentSequence" INTEGER NOT NULL DEFAULT 0,
                     ADD COLUMN "rentsRead" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "RentReceipt" (
  "ownerId" TEXT NOT NULL REFERENCES "Player"("id") ON UPDATE CASCADE,
  "sequence" INTEGER NOT NULL CHECK ("sequence" > 0),
  "rentalId" TEXT NOT NULL REFERENCES "Rental"("id") ON UPDATE CASCADE,
  "day" INTEGER NOT NULL CHECK ("day" > 0),
  "transactionId" TEXT NOT NULL UNIQUE REFERENCES "Transaction"("id") ON UPDATE CASCADE,
  PRIMARY KEY ("ownerId", "sequence"),
  UNIQUE ("rentalId", "day")
);
