-- Fase 5/6/7: carrossel de prova social, consentimento de WhatsApp do aluno.
-- Aplicar com: prisma migrate deploy

CREATE TYPE "CarouselType" AS ENUM ('TESTIMONIALS', 'APPROVED_PHOTOS');
CREATE TYPE "MediaType" AS ENUM ('FOTO', 'VIDEO');

ALTER TABLE "Student" ADD COLUMN "consentWhatsapp" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CarouselItem" (
  "id" TEXT NOT NULL,
  "carousel" "CarouselType" NOT NULL,
  "mediaType" "MediaType" NOT NULL DEFAULT 'FOTO',
  "studentName" TEXT,
  "category" TEXT,
  "text" TEXT,
  "imageUrl" TEXT,
  "imageAlt" TEXT,
  "consentImage" BOOLEAN NOT NULL DEFAULT false,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "order" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CarouselItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarouselItem_carousel_published_order_idx"
  ON "CarouselItem"("carousel", "published", "order");
