-- No invoice for this job (docs/specs/contractor-invoices/easier-sending.md). Additive: one new table. Roll forward only.

-- CreateTable
CREATE TABLE "InvoiceSkip" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceSkip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceSkip_contactId_idx" ON "InvoiceSkip"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceSkip_taskId_contactId_key" ON "InvoiceSkip"("taskId", "contactId");

-- AddForeignKey
ALTER TABLE "InvoiceSkip" ADD CONSTRAINT "InvoiceSkip_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceSkip" ADD CONSTRAINT "InvoiceSkip_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InvoiceSkip" ENABLE ROW LEVEL SECURITY;
