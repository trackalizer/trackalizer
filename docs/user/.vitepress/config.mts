import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import llmstxt from "vitepress-plugin-llms";
import { defineConfig, type DefaultTheme, type HeadConfig, type TransformContext } from "vitepress";

// User documentation, published at docs.trackalizer.de (German at the root, English under /en/).
// Build: pnpm build (in docs/user); publish into the website repo: pnpm run publish.

function sidebarDe(): DefaultTheme.SidebarItem[] {
  return [
    {
      text: "Einstieg",
      items: [
        { text: "Was ist Trackalizer?", link: "/" },
        { text: "Installation", link: "/start/installation" },
        { text: "Erste Schritte", link: "/start/first-steps" },
        { text: "Android-App", link: "/start/android-app" },
      ],
    },
    {
      text: "Bereiche",
      items: [
        { text: "Ernährung", link: "/areas/nutrition" },
        { text: "Körper und Aktivität", link: "/areas/body-activity" },
        { text: "Kontakte und Kalender", link: "/areas/calendar" },
        { text: "Offene Posten", link: "/areas/ledgers" },
        { text: "Einkauf und Vorrat", link: "/areas/shopping" },
        { text: "Inventar", link: "/areas/inventory" },
        { text: "Fahrzeuge", link: "/areas/vehicles" },
        { text: "Finanzen", link: "/areas/finances" },
        { text: "Depots", link: "/areas/depots" },
        { text: "Zusammenhänge", link: "/areas/insights" },
      ],
    },
    {
      text: "Betrieb",
      items: [
        { text: "Verwaltung", link: "/operation/admin" },
        { text: "KI-Clients (MCP)", link: "/operation/mcp" },
      ],
    },
  ];
}

function sidebarEn(): DefaultTheme.SidebarItem[] {
  return [
    {
      text: "Getting started",
      items: [
        { text: "What is Trackalizer?", link: "/en/" },
        { text: "Installation", link: "/en/start/installation" },
        { text: "First steps", link: "/en/start/first-steps" },
        { text: "Android app", link: "/en/start/android-app" },
      ],
    },
    {
      text: "Areas",
      items: [
        { text: "Nutrition", link: "/en/areas/nutrition" },
        { text: "Body and activity", link: "/en/areas/body-activity" },
        { text: "Contacts and calendar", link: "/en/areas/calendar" },
        { text: "Open items", link: "/en/areas/ledgers" },
        { text: "Shopping and stock", link: "/en/areas/shopping" },
        { text: "Inventory", link: "/en/areas/inventory" },
        { text: "Vehicles", link: "/en/areas/vehicles" },
        { text: "Finances", link: "/en/areas/finances" },
        { text: "Portfolios", link: "/en/areas/depots" },
        { text: "Insights", link: "/en/areas/insights" },
      ],
    },
    {
      text: "Operation",
      items: [
        { text: "Administration", link: "/en/operation/admin" },
        { text: "AI clients (MCP)", link: "/en/operation/mcp" },
      ],
    },
  ];
}

// Path the site is served under: "/" on docs.trackalizer.de; DOCS_BASE for a sub-path.
const base = process.env.DOCS_BASE ?? "/";
const origin = "https://docs.trackalizer.de";

// Open Graph and Twitter card tags: one share image per language (the website's), the page's
// page description (see describe below).
const share = {
  de: {
    lang: "de-DE",
    home: "",
    guide: "Trackalizer – Handbuch",
    locale: "de_DE",
    alternate: "en_US",
    image: "https://trackalizer.de/assets/og-de.jpg",
    alt: "Trackalizer: Tracking + Analyzing = Trackalizer, daneben die Übersicht der App mit Ernährung, Körper, Kalender und Kontakten",
  },
  en: {
    lang: "en-GB",
    home: "en/",
    guide: "Trackalizer – User guide",
    locale: "en_US",
    alternate: "de_DE",
    image: "https://trackalizer.de/assets/og-en.jpg",
    alt: "Trackalizer: tracking + analyzing = Trackalizer, next to the app overview with nutrition, body, calendar and contacts",
  },
};

// Description of a page without one in its front matter: the first paragraph of its Markdown,
// as many whole sentences as fit into about 160 characters.
function describe(markdown: string): string | undefined {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n/, "");
  const paragraph = body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => /^[\p{L}*\[]/u.test(block));
  if (!paragraph) return undefined;
  const text = paragraph
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [text];
  let description = "";
  for (const sentence of sentences) {
    if (description && (description + sentence).trim().length > 160) break;
    description += sentence;
  }
  description = description.trim();
  if (description.length > 200) description = `${description.slice(0, 160).replace(/\s+\S*$/, "")} …`;
  return description;
}

// schema.org data (JSON-LD): the guide as a WebSite about the software; every other page a
// TechArticle in it, with a breadcrumb back to the guide's home page.
function structuredData(
  lang: (typeof share)["de"],
  page: { url: string; title: string; description: string; isHome: boolean },
): HeadConfig {
  const home = `${origin}${base}${lang.home}`;
  const software = {
    "@type": "SoftwareApplication",
    "@id": "https://trackalizer.de/#software",
    name: "Trackalizer",
    url: "https://trackalizer.de/",
    applicationCategory: "LifestyleApplication",
    operatingSystem: "Docker, Android",
    license: "https://www.gnu.org/licenses/agpl-3.0.html",
    isAccessibleForFree: true,
  };
  const website = {
    "@type": "WebSite",
    "@id": `${home}#website`,
    name: lang.guide,
    url: home,
    inLanguage: lang.lang,
    about: { "@id": software["@id"] },
    ...(page.isHome ? { description: page.description } : {}),
  };
  const graph: object[] = [software, website];
  if (!page.isHome) {
    graph.push(
      {
        "@type": "TechArticle",
        "@id": `${page.url}#article`,
        headline: page.title,
        description: page.description,
        url: page.url,
        mainEntityOfPage: page.url,
        inLanguage: lang.lang,
        image: lang.image,
        isPartOf: { "@id": website["@id"] },
        about: { "@id": software["@id"] },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: lang.guide, item: home },
          { "@type": "ListItem", position: 2, name: page.title, item: page.url },
        ],
      },
    );
  }
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return ["script", { type: "application/ld+json" }, json];
}

// The Markdown copies keep the pages' relative links (../start/first-steps), which the static
// server cannot resolve. Make them absolute links to the Markdown copies.
function absoluteMarkdownLinks(markdown: string, pageUrl: string): string {
  return markdown.replace(/\]\(((?:\.\.?\/)[^)\s#]*)?(#[^)\s]*)?\)/g, (match, path?: string, hash?: string) => {
    if (!path) return hash ? `](${pageUrl}${hash})` : match;
    const target = new URL(path, pageUrl).href.replace(/(\.html|\.md)?$/, ".md");
    return `](${target}${hash ?? ""})`;
  });
}

function fixMarkdownLinks(outDir: string) {
  for (const entry of readdirSync(join(outDir, "en"), { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".md")) continue;
    const file = join(outDir, "en", entry);
    writeFileSync(file, absoluteMarkdownLinks(readFileSync(file, "utf8"), `${origin}${base}en/${entry}`));
  }
  // llms-full.txt: every page starts with front matter that names its url
  const full = join(outDir, "llms-full.txt");
  const parts = readFileSync(full, "utf8").split(/(?=^---\nurl: )/m);
  const fixed = parts.map((part) => {
    const url = /^---\nurl: (\S+)/.exec(part)?.[1];
    return url ? absoluteMarkdownLinks(part, url) : part;
  });
  writeFileSync(full, fixed.join(""));
}

// hreflang links between a German page and its English counterpart (same file name under en/).
// Left out when the counterpart does not exist. x-default points to the German page.
function languageLinks(relativePath: string, srcDir: string): HeadConfig[] {
  const de = relativePath.replace(/^en\//, "");
  const en = `en/${de}`;
  if (!existsSync(join(srcDir, de)) || !existsSync(join(srcDir, en))) return [];
  const href = (page: string) =>
    `${origin}${base}${page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, ".html")}`;
  return [
    ["link", { rel: "alternate", hreflang: "de", href: href(de) }],
    ["link", { rel: "alternate", hreflang: "en", href: href(en) }],
    ["link", { rel: "alternate", hreflang: "x-default", href: href(de) }],
  ];
}

function shareTags(ctx: TransformContext): HeadConfig[] {
  const { pageData } = ctx;
  if (pageData.isNotFound) return [];
  // Home pages carry the full title in their front matter ("Trackalizer – Handbuch").
  const isHome = pageData.frontmatter.layout === "home";
  const title = isHome ? pageData.title : ctx.title;
  const lang = pageData.relativePath.startsWith("en/") ? share.en : share.de;
  const description = ctx.description;
  const path = pageData.relativePath.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, ".html");
  const url = `${origin}${base}${path}`;
  const og = (property: string, content: string): HeadConfig => ["meta", { property, content }];
  const tw = (name: string, content: string): HeadConfig => ["meta", { name, content }];
  return [
    ["link", { rel: "canonical", href: url }],
    ...languageLinks(pageData.relativePath, ctx.siteConfig.srcDir),
    og("og:type", "article"),
    og("og:site_name", "Trackalizer"),
    og("og:locale", lang.locale),
    og("og:locale:alternate", lang.alternate),
    og("og:url", url),
    og("og:title", title),
    og("og:description", description),
    og("og:image", lang.image),
    og("og:image:type", "image/jpeg"),
    og("og:image:width", "1200"),
    og("og:image:height", "630"),
    og("og:image:alt", lang.alt),
    tw("twitter:card", "summary_large_image"),
    tw("twitter:title", title),
    tw("twitter:description", description),
    tw("twitter:image", lang.image),
    tw("twitter:image:alt", lang.alt),
    structuredData(lang, {
      url,
      title: isHome ? title : pageData.title,
      description,
      isHome,
    }),
  ];
}

export default defineConfig({
  title: "Trackalizer",
  base,
  outDir: "dist",
  srcExclude: ["README.md", "scripts/**"],
  // Plain .html links: the site is served as static files without rewrites.
  cleanUrls: false,
  sitemap: { hostname: "https://docs.trackalizer.de/" },
  head: [["link", { rel: "icon", type: "image/svg+xml", href: `${base}favicon.svg` }]],
  // llms.txt, llms-full.txt and a Markdown copy of every page, from the English pages only
  // (one language is enough for language models), with absolute links.
  vite: {
    plugins: [
      llmstxt({
        // German pages sit at the root; only en/ goes in (its home page is only links)
        ignoreFiles: ["*.md", "start/**", "areas/**", "operation/**", "en/index.md"],
        domain: origin,
        sidebar: sidebarEn(),
        injectLLMHint: false,
        customTemplateVariables: {
          title: "Trackalizer user guide",
          description: "User guide for Trackalizer, a self-hosted personal tracker for nutrition, body and activity, calendar, household, inventory, vehicles, finances and portfolios – on the web and as an Android app.",
          details: "Trackalizer runs as a single Docker container with a SQLite file. The German version of this guide is at https://docs.trackalizer.de/, the project site at https://trackalizer.de/.",
        },
      }),
    ],
  },
  transformPageData(pageData, { siteConfig }) {
    if (pageData.frontmatter.description || pageData.isNotFound) return;
    const tagline = pageData.frontmatter.hero?.tagline as string | undefined;
    const source = readFileSync(join(siteConfig.srcDir, pageData.relativePath), "utf8");
    const description = tagline ?? describe(source);
    if (description) pageData.description = description;
  },
  transformHead: (ctx) => shareTags(ctx),
  buildEnd: (siteConfig) => fixMarkdownLinks(siteConfig.outDir),
  themeConfig: {
    logo: "/logo.svg",
    search: {
      provider: "local",
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: "Suchen", buttonAriaLabel: "Suchen" },
              modal: {
                displayDetails: "Details anzeigen",
                resetButtonTitle: "Suche zurücksetzen",
                backButtonTitle: "Suche schließen",
                noResultsText: "Keine Treffer für",
                footer: { selectText: "auswählen", navigateText: "wechseln", closeText: "schließen" },
              },
            },
          },
        },
      },
    },
  },
  locales: {
    root: {
      label: "Deutsch",
      lang: "de-DE",
      description: "Benutzerhandbuch für Trackalizer, den selbst gehosteten persönlichen Tracker.",
      themeConfig: {
        nav: [{ text: "trackalizer.de", link: "https://trackalizer.de/" }],
        sidebar: sidebarDe(),
        outline: { level: [2, 3], label: "Auf dieser Seite" },
        docFooter: { prev: "Zurück", next: "Weiter" },
        darkModeSwitchLabel: "Farbschema",
        lightModeSwitchTitle: "Zu hell wechseln",
        darkModeSwitchTitle: "Zu dunkel wechseln",
        sidebarMenuLabel: "Menü",
        returnToTopLabel: "Nach oben",
        langMenuLabel: "Sprache",
        skipToContentLabel: "Zum Inhalt springen",
        notFound: {
          title: "Seite nicht gefunden",
          quote: "Diese Seite gibt es (noch) nicht.",
          linkText: "Zur Startseite",
          linkLabel: "Zur Startseite",
        },
        footer: { message: "Trackalizer wird Open Source unter der AGPL-3.0." },
      },
    },
    en: {
      label: "English",
      lang: "en-GB",
      link: "/en/",
      description: "User guide for Trackalizer, the self-hosted personal tracker.",
      themeConfig: {
        nav: [{ text: "trackalizer.de", link: "https://trackalizer.de/en/" }],
        sidebar: sidebarEn(),
        outline: { level: [2, 3], label: "On this page" },
        footer: { message: "Trackalizer will be open source under the AGPL-3.0." },
      },
    },
  },
});
