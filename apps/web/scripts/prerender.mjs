import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const dist = join(root, "dist");
const siteUrl = process.env.SITE_URL ?? "https://exemplo.invalid";
const apiUrl = process.env.API_URL ?? "http://localhost:3000/api/v1";
const FETCH_TIMEOUT_MS = 3000;

if (!process.env.SITE_URL) {
  console.warn(
    "[prerender] SITE_URL nao definido: canonical, sitemap e robots usam um dominio de exemplo.",
  );
}

const ssrEntry = join(root, "dist-ssr", "entry-server.js");
const { render } = await import(pathToFileURL(ssrEntry).href);

/**
 * Busca conteudo e planos publicados.
 * Se a API nao responder a tempo, devolve null e o site usa o padrao — o build
 * nunca falha por causa da API (spec, FR-026).
 */
async function fetchContent() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const [contentResponse, plansResponse, carouselsResponse, settingsResponse] = await Promise.all([
      fetch(`${apiUrl}/public/content`, { signal: controller.signal }),
      fetch(`${apiUrl}/public/plans`, { signal: controller.signal }),
      fetch(`${apiUrl}/public/carousels`, { signal: controller.signal }),
      fetch(`${apiUrl}/public/settings`, { signal: controller.signal }),
    ]);

    if (!contentResponse.ok || !plansResponse.ok || !carouselsResponse.ok || !settingsResponse.ok) {
      throw new Error(
        `API respondeu ${contentResponse.status}/${plansResponse.status}/${carouselsResponse.status}/${settingsResponse.status}`,
      );
    }

    const text = await contentResponse.json();
    const plans = await plansResponse.json();
    const carousels = await carouselsResponse.json();
    const settings = await settingsResponse.json();

    console.log(
      `[prerender] conteudo carregado da API (${Object.keys(text).length} blocos, ${plans.length} planos, ${carousels.testimonials.length + carousels.photos.length} itens de carrossel)`,
    );

    return { text, plans, carousels, settings };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[prerender] API indisponivel (${reason}). Usando conteudo padrao.`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const content = await fetchContent();

const routes = ["/", "/privacidade", "/termos"];
const template = await readFile(join(dist, "index.html"), "utf8");

const SEO_BLOCK = /<!--seo:start-->[\s\S]*?<!--seo:end-->/;

if (!SEO_BLOCK.test(template)) {
  throw new Error("Marcador <!--seo:start--> nao encontrado no index.html gerado");
}

// JSON embutido para o cliente hidratar com exatamente o mesmo conteudo.
const contentScript = content
  ? `<script>window.__DESTAK_CONTENT__=${JSON.stringify(content).replace(/</g, "\\u003c")}</script>`
  : "";

for (const route of routes) {
  const { html, head } = render(route, siteUrl, content);

  const page = template
    .replace(SEO_BLOCK, `<!--seo:start-->\n    ${head}\n    <!--seo:end-->`)
    .replace(
      '<div id="root"></div>',
      `${contentScript}<div id="root">${html}</div>`,
    );

  const file =
    route === "/" ? join(dist, "index.html") : join(dist, route.slice(1), "index.html");

  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, page, "utf8");
  console.log(`[prerender] ${route} -> ${file.replace(root, ".")}`);
}

const base = siteUrl.replace(/\/$/, "");

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...routes.map((route) => `  <url><loc>${base}${route}</loc></url>`),
  "</urlset>",
  "",
].join("\n");

await writeFile(join(dist, "sitemap.xml"), sitemap, "utf8");

const robots = [
  "User-agent: *",
  "Allow: /",
  "Disallow: /admin",
  "Disallow: /aluno",
  "Disallow: /instrutor",
  "",
  `Sitemap: ${base}/sitemap.xml`,
  "",
].join("\n");

await writeFile(join(dist, "robots.txt"), robots, "utf8");

console.log("[prerender] sitemap.xml e robots.txt gerados");
