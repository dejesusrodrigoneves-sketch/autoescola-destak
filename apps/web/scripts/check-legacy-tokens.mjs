#!/usr/bin/env node
/**
 * Anti-regressão do design system Cursor (plano Task 7).
 *
 * Verifica que nenhum arquivo-fonte do apps/web usa mais os tokens/classes do
 * tema antigo "Hungry Tiger" nem literais de cor hex legados. Sai com código 1
 * e lista os resíduos quando algo é encontrado.
 *
 * Uso: node apps/web/scripts/check-legacy-tokens.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const webRoot = join(here, ".."); // apps/web
const srcDir = join(webRoot, "src");

// Classes/vars do tema antigo que não podem mais existir no source.
const LEGACY_PATTERNS = [
  { name: "bg-rust", re: /\bbg-rust\b/ },
  { name: "text-gold", re: /\btext-gold\b/ },
  { name: "bg-gold", re: /\bbg-gold\b/ },
  { name: "border-gold", re: /\bborder-gold\b/ },
  { name: "bg-clove", re: /\bbg-clove\b/ },
  { name: "bg-spice", re: /\bbg-spice\b/ },
  { name: "border-cardamom", re: /\bborder-cardamom\b/ },
  { name: "border-chili / bg-chili", re: /\b(bg|border)-chili\b/ },
  { name: "from-saffron / to-*saffron*", re: /\b(via|from|to)-saffron\b/ },
  { name: "--color-gold (var)", re: /--color-gold\b/ },
  { name: "--color-rust|--color-clove|--color-spice|--color-cardamom|--color-saffron|--color-chili", re: /--color-(rust|clove|spice|cardamom|saffron|chili)\b/ },
  { name: "@fontsource/antonio", re: /@fontsource\/antonio/ },
  { name: "hex legado #faae33|#823513|#9f531b|#402011|#281006|#6b2e12|#d1255c", re: /#(faae33|823513|9f531b|402011|281006|6b2e12|d1255c)/i },
  { name: "hex legado texto #ff9db8|#ffb3c9", re: /#(ff9db8|ffb3c9)/i },
];

// Arquivos em si que não devem mais existir (artefatos da tentativa Vercel).
const FORBIDDEN_FILES = [
  join(srcDir, "routes", "Mockup.tsx"),
  join(srcDir, "routes", "MockupCursor.tsx"),
  join(srcDir, "components", "ui-cursor.tsx"),
  join(srcDir, "components", "layout-cursor.tsx"),
  join(srcDir, "styles", "theme-cursor.css"),
];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist" || entry === "dist-ssr") continue;
      out.push(...walk(full));
    } else if (/\.(tsx?|jsx?|css|html)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

let failures = 0;

for (const file of FORBIDDEN_FILES) {
  try {
    readFileSync(file);
    console.error(`FALHA  arquivo legado ainda existe: ${relative(webRoot, file)}`);
    failures += 1;
  } catch {
    // ausente = ok
  }
}

for (const file of walk(srcDir)) {
  const content = readFileSync(file, "utf8");
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const pattern of LEGACY_PATTERNS) {
      if (pattern.re.test(line)) {
        console.error(
          `FALHA  ${relative(webRoot, file)}:${index + 1}  [${pattern.name}]`,
        );
        failures += 1;
      }
    }
  });
}

if (failures > 0) {
  console.error(`\ncheck-legacy-tokens: ${failures} resíduo(s) do tema antigo.`);
  process.exit(1);
}

console.log("check-legacy-tokens: OK — nenhum resíduo do tema Hungry Tiger.");
