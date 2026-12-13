-- CreateTable
CREATE TABLE "DailyCheckin" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "lastDate" TEXT NOT NULL,
    "streak" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" DATETIME NOT NULL
);
