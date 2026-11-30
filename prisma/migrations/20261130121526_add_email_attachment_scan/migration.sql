-- CreateTable
CREATE TABLE "email_attachment_scan" (
    "userId" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_attachment_scan_pkey" PRIMARY KEY ("userId","attachmentId")
);

-- AddForeignKey
ALTER TABLE "email_attachment_scan" ADD CONSTRAINT "email_attachment_scan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
