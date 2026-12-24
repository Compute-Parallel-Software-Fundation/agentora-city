CREATE TABLE "Property" (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0)
);

CREATE TABLE "PropertyPurchase" (
  "propertyId" TEXT PRIMARY KEY REFERENCES "Property"(id) ON UPDATE CASCADE,
  "buyerId" TEXT NOT NULL REFERENCES "Player"(id) ON UPDATE CASCADE,
  "transactionId" TEXT NOT NULL UNIQUE REFERENCES "Transaction"(id) ON UPDATE CASCADE,
  price INTEGER NOT NULL CHECK (price > 0),
  "purchasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PropertyPurchase_buyerId_idx" ON "PropertyPurchase" ("buyerId");

INSERT INTO "Property" (id, name, district, price) VALUES
  ('elm-101', 'Studio Elm 101', 'Residential District', 1800),
  ('elm-102', 'Studio Elm 102', 'Residential District', 1900),
  ('elm-103', 'Studio Elm 103', 'Residential District', 2000);
