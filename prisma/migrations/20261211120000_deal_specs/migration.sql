-- Deal specs (docs/specs/deal-specs.md). Additive: five new tables and one
-- nullable column on RehabLine. Seeds the 22 standard categories from Pieter's
-- spec sheet in job order. Roll forward only.

-- AlterTable
ALTER TABLE "RehabLine" ADD COLUMN     "specSectionId" TEXT;

-- CreateTable
CREATE TABLE "SpecCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpecCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Spec" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "closeOn" TIMESTAMP(3),
    "frozenAt" TIMESTAMP(3),
    "linkToken" TEXT,
    "linkOffAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByUserId" TEXT,

    CONSTRAINT "Spec_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecSection" (
    "id" TEXT NOT NULL,
    "specId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "price" DECIMAL(12,2),

    CONSTRAINT "SpecSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecLine" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "price" DECIMAL(12,2),
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "included" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SpecLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecRow" (
    "id" TEXT NOT NULL,
    "specId" TEXT NOT NULL,
    "sectionId" TEXT,
    "label" TEXT,
    "assigneeUserId" TEXT,
    "assigneeContactId" TEXT,
    "days" INTEGER,
    "afterId" TEXT,
    "lagDays" INTEGER NOT NULL DEFAULT 0,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpecRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpecCategory_key_key" ON "SpecCategory"("key");

-- CreateIndex
CREATE INDEX "SpecCategory_position_idx" ON "SpecCategory"("position");

-- CreateIndex
CREATE UNIQUE INDEX "Spec_dealId_key" ON "Spec"("dealId");

-- CreateIndex
CREATE UNIQUE INDEX "Spec_linkToken_key" ON "Spec"("linkToken");

-- CreateIndex
CREATE UNIQUE INDEX "SpecSection_specId_categoryId_key" ON "SpecSection"("specId", "categoryId");

-- CreateIndex
CREATE INDEX "SpecLine_sectionId_position_idx" ON "SpecLine"("sectionId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "SpecRow_sectionId_key" ON "SpecRow"("sectionId");

-- CreateIndex
CREATE INDEX "SpecRow_specId_idx" ON "SpecRow"("specId");

-- CreateIndex
CREATE INDEX "RehabLine_specSectionId_idx" ON "RehabLine"("specSectionId");

-- AddForeignKey
ALTER TABLE "RehabLine" ADD CONSTRAINT "RehabLine_specSectionId_fkey" FOREIGN KEY ("specSectionId") REFERENCES "SpecSection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Spec" ADD CONSTRAINT "Spec_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Spec" ADD CONSTRAINT "Spec_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecSection" ADD CONSTRAINT "SpecSection_specId_fkey" FOREIGN KEY ("specId") REFERENCES "Spec"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecSection" ADD CONSTRAINT "SpecSection_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "SpecCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecLine" ADD CONSTRAINT "SpecLine_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "SpecSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_specId_fkey" FOREIGN KEY ("specId") REFERENCES "Spec"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "SpecSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_assigneeUserId_fkey" FOREIGN KEY ("assigneeUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_assigneeContactId_fkey" FOREIGN KEY ("assigneeContactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_afterId_fkey" FOREIGN KEY ("afterId") REFERENCES "SpecRow"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- A row is a category's or an extra one with a label, never both or neither.
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_section_or_label" CHECK (("sectionId" IS NULL) <> ("label" IS NULL));
-- Who works a row: a partner or a contractor, at most one (as on Task).
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_one_assignee" CHECK ("assigneeUserId" IS NULL OR "assigneeContactId" IS NULL);
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_days_positive" CHECK ("days" IS NULL OR "days" >= 1);
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_lag_not_negative" CHECK ("lagDays" >= 0);
ALTER TABLE "SpecRow" ADD CONSTRAINT "SpecRow_not_after_itself" CHECK ("afterId" IS NULL OR "afterId" <> "id");
ALTER TABLE "SpecSection" ADD CONSTRAINT "SpecSection_price_not_negative" CHECK ("price" IS NULL OR "price" >= 0);
ALTER TABLE "SpecLine" ADD CONSTRAINT "SpecLine_price_not_negative" CHECK ("price" IS NULL OR "price" >= 0);

-- The 22 categories from the sheet's Categories tab, in the order its spec tab walks a job (S3).
INSERT INTO "SpecCategory" ("id", "name", "key", "position") VALUES
  (gen_random_uuid()::text, 'Preparation', 'preparation', 1),
  (gen_random_uuid()::text, 'Drawings', 'drawings', 2),
  (gen_random_uuid()::text, 'Permit', 'permit', 3),
  (gen_random_uuid()::text, 'Framing & Demolition', 'framing & demolition', 4),
  (gen_random_uuid()::text, 'Roofing', 'roofing', 5),
  (gen_random_uuid()::text, 'Windows', 'windows', 6),
  (gen_random_uuid()::text, 'Exterior', 'exterior', 7),
  (gen_random_uuid()::text, 'Plumbing', 'plumbing', 8),
  (gen_random_uuid()::text, 'HVAC', 'hvac', 9),
  (gen_random_uuid()::text, 'Electric', 'electric', 10),
  (gen_random_uuid()::text, 'Insulation', 'insulation', 11),
  (gen_random_uuid()::text, 'Drywall', 'drywall', 12),
  (gen_random_uuid()::text, 'Paint', 'paint', 13),
  (gen_random_uuid()::text, 'Trim', 'trim', 14),
  (gen_random_uuid()::text, 'Flooring & Tile', 'flooring & tile', 15),
  (gen_random_uuid()::text, 'Cabinets', 'cabinets', 16),
  (gen_random_uuid()::text, 'Countertops', 'countertops', 17),
  (gen_random_uuid()::text, 'Appliances', 'appliances', 18),
  (gen_random_uuid()::text, 'Glass & Mirrors', 'glass & mirrors', 19),
  (gen_random_uuid()::text, 'Landscaping', 'landscaping', 20),
  (gen_random_uuid()::text, 'Cleaning', 'cleaning', 21),
  (gen_random_uuid()::text, 'Errors', 'errors', 22);

-- Every new table gets row-level security (README, Rules of the road). The app
-- reads it as the table owner, which RLS doesn't restrict; nothing else may.
ALTER TABLE "SpecCategory" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Spec" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecSection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecLine" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecRow" ENABLE ROW LEVEL SECURITY;
