-- CreateTable
CREATE TABLE "classification" (
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "level" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "classification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attr_def" (
    "id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB,
    "order" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "attr_def_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "classification_parent_id_idx" ON "classification"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "classification_code_key" ON "classification"("code");

-- CreateIndex
CREATE INDEX "attr_def_class_id_idx" ON "attr_def"("class_id");

-- CreateIndex
CREATE UNIQUE INDEX "attr_def_class_id_key_key" ON "attr_def"("class_id", "key");

-- AddForeignKey
ALTER TABLE "classification" ADD CONSTRAINT "classification_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "classification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attr_def" ADD CONSTRAINT "attr_def_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset" ADD CONSTRAINT "asset_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
