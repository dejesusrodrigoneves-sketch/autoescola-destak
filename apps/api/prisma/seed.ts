import { PrismaClient, type ContentSection } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import { contentDefaults } from "../src/public/defaults";

const prisma = new PrismaClient();

const sectionByPrefix: Record<string, ContentSection> = {
  logo: "HEADER",
  hero: "HERO",
  trust: "TRUST",
  services: "SERVICES",
  how: "HOW",
  plans: "PLANS",
  social: "SOCIAL",
  faq: "FAQ",
  contact: "CONTACT",
  final: "FINAL",
  footer: "FOOTER",
};

async function seedAdmin(): Promise<void> {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@destak.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(9).toString("base64url");

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    console.log(`Admin ja existe: ${email} (senha nao alterada)`);
    return;
  }

  await prisma.user.create({
    data: {
      name: "Administrador",
      email,
      passwordHash: await hash(password),
      role: "ADMIN",
      status: "ACTIVE",
      mustChangePassword: true,
    },
  });

  console.log("Admin criado.");
  console.log(`  e-mail: ${email}`);
  console.log(`  senha provisoria: ${password}`);
  console.log("  Guarde agora: nao e exibida de novo.");
}

async function seedContent(): Promise<void> {
  const rows = await prisma.siteContent.findMany({ select: { key: true } });
  const existing = new Set(rows.map((row) => row.key));

  let created = 0;

  for (const [key, value] of Object.entries(contentDefaults)) {
    if (existing.has(key)) continue;

    const prefix = key.split(".")[0] ?? "hero";

    //Blocos de midia (logo, foto do topo) sao do tipo IMAGE e nao sao obrigatorios.
    const isMedia = key.endsWith(".url") || key.endsWith(".image");

    await prisma.siteContent.create({
      data: {
        key,
        section: sectionByPrefix[prefix] ?? "HERO",
        type: isMedia ? "IMAGE" : "TEXT",
        value,
        maxLength: isMedia ? 500 : 400,
        required: key.startsWith("hero.") && !isMedia,
      },
    });

    created += 1;
  }

  console.log(`Conteudo: ${created} blocos criados, ${existing.size} ja existiam.`);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PROD_SEED !== "1") {
    throw new Error("Seed bloqueado em producao. Defina ALLOW_PROD_SEED=1 se for intencional.");
  }

  await seedAdmin();
  await seedContent();
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
