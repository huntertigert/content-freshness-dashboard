import { Router, type IRouter } from "express";
import { db, pagesTable } from "@workspace/db";
import { eq, gte, sql } from "drizzle-orm";
import { anthropic } from "@workspace/integrations-claude-ai-server";
import { batchProcess } from "@workspace/integrations-claude-ai-server/batch";
import { getAllSettings, getSetting, setSetting } from "./settings.js";
import { requireAdmin } from "../middlewares/requireAdmin.js";

const router: IRouter = Router();

// ─── Sitemap helpers ─────────────────────────────────────────────────────────

interface SitemapEntry {
  url: string;
  lastmod: string | null;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "ContentFreshnessDashboard/1.0" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

function stripCdata(value: string): string {
  return value.replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim();
}

function extractTags(xml: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi");
  const matches: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(xml)) !== null) {
    matches.push(m[1].trim());
  }
  return matches;
}

function extractTag(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i").exec(xml);
  return m ? stripCdata(m[1].trim()) : null;
}

async function parseSitemap(url: string, depth = 0): Promise<SitemapEntry[]> {
  if (depth > 3) return [];
  const xml = await fetchText(url);
  const entries: SitemapEntry[] = [];

  const sitemapLocs = extractTags(xml, "sitemap")
    .map((s) => extractTag(s, "loc"))
    .filter(Boolean) as string[];
  if (sitemapLocs.length > 0) {
    for (const loc of sitemapLocs.slice(0, 20)) {
      const sub = await parseSitemap(loc, depth + 1);
      entries.push(...sub);
    }
    return entries;
  }

  const urlBlocks = extractTags(xml, "url");
  for (const block of urlBlocks) {
    const loc = extractTag(block, "loc");
    const lastmod = extractTag(block, "lastmod");
    if (loc) entries.push({ url: loc, lastmod });
  }
  return entries;
}

// ─── HTML scraping helpers ────────────────────────────────────────────────────

interface PageMeta {
  title: string | null;
  excerpt: string | null;
  wordCount: number;
}

const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|svg|ico|bmp|tiff?|pdf|zip|gz|tar|mp[34]|wav|mov|avi|webm|woff2?|ttf|eot|otf|css|js|json|xml|csv|xls[xm]?|docx?|pptx?)(\?|#|$)/i;

function sanitizeText(s: string | null): string | null {
  if (!s) return null;
  // Strip null bytes & other control chars Postgres rejects in text columns.
  const cleaned = s.replace(/\u0000/g, "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
  return cleaned || null;
}

async function scrapePageMeta(url: string): Promise<PageMeta> {
  try {
    if (BINARY_EXT_RE.test(url)) {
      return { title: null, excerpt: null, wordCount: 0 };
    }

    const res = await fetch(url, {
      headers: { "User-Agent": "ContentFreshnessDashboard/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { title: null, excerpt: null, wordCount: 0 };

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (contentType && !contentType.includes("html") && !contentType.includes("xml") && !contentType.includes("text/")) {
      return { title: null, excerpt: null, wordCount: 0 };
    }

    const reader = res.body?.getReader();
    if (!reader) return { title: null, excerpt: null, wordCount: 0 };

    const decoder = new TextDecoder();
    let html = "";
    const MAX_BYTES = 200_000;

    while (html.length < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    reader.cancel().catch(() => {});

    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    let title: string | null = null;
    if (titleMatch) {
      title = titleMatch[1]
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
        .replace(/\s+/g, " ")
        .trim();
      if (title) title = title.split(/\s*[|\-–—]\s*/)[0].trim() || title;
    }
    if (!title) {
      const ogTitle = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html)
        || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(html);
      if (ogTitle) title = ogTitle[1].trim();
    }
    if (!title) {
      const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
      if (h1) title = h1[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
    }

    const bodyText = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<(nav|header|footer|aside|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim();

    const wordCount = bodyText.split(/\s+/).filter(Boolean).length;
    const excerpt = bodyText.length > 50 ? bodyText.slice(0, 400) : null;

    return {
      title: sanitizeText(title),
      excerpt: sanitizeText(excerpt),
      wordCount,
    };
  } catch {
    return { title: null, excerpt: null, wordCount: 0 };
  }
}

// ─── AI Citation scoring ──────────────────────────────────────────────────────

interface CitationResult {
  score: number;
  reason: string;
}

async function scoreAiCitation(
  url: string,
  title: string | null,
  wordCount: number,
  excerpt: string | null,
): Promise<CitationResult | null> {
  if (!anthropic) return null;
  const prompt = `You are an SEO expert. Analyze whether AI assistants (Claude, ChatGPT, Gemini) would likely cite this page.

URL: ${url}
Title: ${title || "(unknown)"}
Word count: ${wordCount}
Excerpt: ${excerpt ? excerpt.slice(0, 250) : "(not available)"}

Score 0-100:
80-100 = Highly likely (authoritative, factual, comprehensive, how-to, definition, statistics)
50-79 = Moderately likely (useful but lacks depth or answer structure)
0-49 = Unlikely (thin, promotional, or no factual value)

Respond ONLY with this exact format, nothing else:
SCORE: <number>
REASON: <one sentence>`;

  // Haiku 5.5 thinks by default, and thinking tokens count toward
  // max_tokens, so leave room for it. Low effort keeps the cost down.
  const response = await anthropic.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 1024,
    output_config: { effort: "low" },
    messages: [{ role: "user", content: prompt }],
  });

  const raw = response.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("")
    .trim();

  // Parse SCORE/REASON format
  const scoreMatch = raw.match(/SCORE:\s*(\d+)/i);
  const reasonMatch = raw.match(/REASON:\s*(.+)/i);
  if (scoreMatch) {
    return {
      score: Math.min(100, Math.max(0, parseInt(scoreMatch[1], 10))),
      reason: (reasonMatch?.[1] || "").trim().slice(0, 200),
    };
  }

  // Fallback: try JSON
  try {
    const jsonMatch = raw.match(/\{[\s\S]*?"score"\s*:\s*(\d+)[\s\S]*?"reason"\s*:\s*"([^"]*)"[\s\S]*?\}/);
    if (jsonMatch) {
      return {
        score: Math.min(100, Math.max(0, parseInt(jsonMatch[1], 10))),
        reason: jsonMatch[2].slice(0, 200),
      };
    }
    const parsed = JSON.parse(raw);
    return {
      score: Math.min(100, Math.max(0, Math.round(Number(parsed.score)))),
      reason: String(parsed.reason || "").slice(0, 200),
    };
  } catch {}

  // Last resort: try to find any number
  const anyNum = raw.match(/(\d{1,3})/);
  if (anyNum) {
    return { score: Math.min(100, parseInt(anyNum[1], 10)), reason: raw.slice(0, 200) };
  }

  console.warn("AI citation parse fail for", url, ":", raw.slice(0, 100));
  return { score: 50, reason: "Could not parse AI response" };
}

function citationFields(citation: CitationResult | null) {
  return citation
    ? { aiCitationScore: citation.score, aiCitationReason: citation.reason }
    : {};
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /sync/status
router.get("/status", async (_req, res) => {
  try {
    const map = await getAllSettings();
    res.json({
      lastSitemapSync: map["lastSitemapSync"] ? new Date(map["lastSitemapSync"]) : null,
      lastGscSync: map["lastGscSync"] ? new Date(map["lastGscSync"]) : null,
      sitemapConfigured: !!map["sitemapUrl"],
      gscConfigured: !!map["gscServiceAccountJson"] && !!map["gscSiteUrl"],
    });
  } catch (err) {
    console.error("Error fetching sync status:", err);
    res.status(500).json({ error: "Failed to fetch sync status" });
  }
});

// Extracted so it can be invoked at startup (bootstrap) or from the route.
export interface SitemapSyncResult {
  success: boolean;
  message: string;
  upserted: number;
  errors: string[];
}

export async function runSitemapSync(): Promise<SitemapSyncResult> {
  const errors: string[] = [];
  let upserted = 0;

  const sitemapUrl = await getSetting("sitemapUrl");
  if (!sitemapUrl) {
    return {
      success: false,
      message: "No sitemap URL configured. Go to Settings to add your sitemap URL.",
      upserted: 0,
      errors: [],
    };
  }

  const entries = await parseSitemap(sitemapUrl);
  if (entries.length === 0) {
    return {
      success: false,
      message: "No URLs found in sitemap. Check that the URL is a valid XML sitemap.",
      upserted: 0,
      errors: ["No URLs found in sitemap"],
    };
  }

  const sitemapOrigin = new URL(sitemapUrl).origin;

  // Only track blog posts. Filters out news, resources, taxonomy pages,
  // image assets, and other non-blog WordPress post types that the
  // sitemap also lists.
  const BLOG_PATH_RE = /\/blog\//i;

  const rows: Array<{ url: string; lastUpdated: Date }> = [];
  let skippedNonBlog = 0;
  for (const entry of entries) {
    const lastUpdated = entry.lastmod ? new Date(entry.lastmod) : new Date();
    if (isNaN(lastUpdated.getTime())) {
      errors.push(`Skipped ${entry.url}: invalid date "${entry.lastmod}"`);
      continue;
    }
    let url = entry.url;
    if (url.startsWith("/")) {
      url = sitemapOrigin + url;
    } else if (!url.startsWith("http")) {
      url = sitemapOrigin + "/" + url;
    }
    if (!BLOG_PATH_RE.test(url)) {
      skippedNonBlog++;
      continue;
    }
    rows.push({ url, lastUpdated });
  }
  console.log(`[sitemap] ${rows.length} blog URLs kept, ${skippedNonBlog} non-blog URLs skipped.`);

  // Update sitemap-owned fields in place. Rebuilding the table would erase
  // editorial workflow state, review dates, and search-performance imports.
  const existingPages = await db.select({
    id: pagesTable.id,
    url: pagesTable.url,
    title: pagesTable.title,
    wordCount: pagesTable.wordCount,
    excerpt: pagesTable.excerpt,
  }).from(pagesTable);
  const canonicalizeSitemapUrl = (raw: string) => {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      const path = parsed.pathname.replace(/\/+/g, "/").replace(/\/$/, "").toLowerCase();
      return `${host}${path}`;
    } catch {
      return raw.toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    }
  };
  const existingByUrl = new Map(
    existingPages.map((page) => [canonicalizeSitemapUrl(page.url), page]),
  );

  const CHUNK_SIZE = 50;
  console.log(`Processing ${rows.length} pages in chunks of ${CHUNK_SIZE}...`);

  for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
    const chunk = rows.slice(start, start + CHUNK_SIZE);
    console.log(`  Chunk ${Math.floor(start / CHUNK_SIZE) + 1}: pages ${start + 1}-${start + chunk.length}`);

    const metaResults = await batchProcess(
      chunk,
      (row) => scrapePageMeta(row.url),
      { concurrency: 3, retries: 1 },
    );

    const citationResults = await batchProcess(
      chunk.map((row, i) => ({ row, meta: metaResults[i]! })),
      ({ row, meta }) =>
        scoreAiCitation(row.url, meta.title, meta.wordCount, meta.excerpt),
      { concurrency: 3, retries: 2 },
    );

    for (let i = 0; i < chunk.length; i++) {
      const row = chunk[i]!;
      const meta = metaResults[i] ?? { title: null, excerpt: null, wordCount: 0 };
      const citation = citationResults[i] ?? null;
      try {
        const existing = existingByUrl.get(canonicalizeSitemapUrl(row.url));
        if (existing) {
          await db.update(pagesTable).set({
            url: row.url,
            lastUpdated: row.lastUpdated,
            title: meta.title ?? existing.title,
            wordCount: meta.wordCount > 0 ? meta.wordCount : existing.wordCount,
            excerpt: meta.excerpt ?? existing.excerpt,
            ...citationFields(citation),
          }).where(eq(pagesTable.id, existing.id));
        } else {
          const [inserted] = await db.insert(pagesTable).values({
            url: row.url,
            title: meta.title,
            lastUpdated: row.lastUpdated,
            clicks30d: 0,
            clicksPrev30d: 0,
            wordCount: meta.wordCount,
            excerpt: meta.excerpt,
            ...citationFields(citation),
          }).returning({
            id: pagesTable.id,
            url: pagesTable.url,
            title: pagesTable.title,
            wordCount: pagesTable.wordCount,
            excerpt: pagesTable.excerpt,
          });
          if (inserted) {
            existingByUrl.set(canonicalizeSitemapUrl(row.url), inserted);
          }
        }
        upserted++;
      } catch (rowErr) {
        errors.push(`Error inserting ${row.url}: ${String(rowErr)}`);
      }
    }
  }

  await setSetting("lastSitemapSync", new Date().toISOString());

  return {
    success: true,
    message: `Sync complete — ${upserted} pages in sync (existing statuses preserved).`,
    upserted,
    errors: errors.slice(0, 10),
  };

}

// POST /sync/rescore-ai — re-score AI citation, optionally filtered by timeline
router.post("/rescore-ai", async (req, res) => {
  let updated = 0;
  if (!anthropic) {
    res.status(400).json({ success: false, error: "AI scoring is not configured: set ANTHROPIC_API_KEY." });
    return;
  }
  const errors: string[] = [];

  try {
    const maxAgeDays: Record<string, number> = {
      "1m": 30, "3m": 90, "6m": 180, "1y": 365, "1.5y": 548, "2y": 730,
    };
    const filter = req.body?.dateFilter as string | undefined;
    const days = filter && maxAgeDays[filter];

    let query = db.select().from(pagesTable);
    if (days) {
      const cutoff = new Date(Date.now() - days * 86400000);
      query = query.where(gte(pagesTable.lastUpdated, cutoff)) as any;
    }
    const allPages = await query.orderBy(pagesTable.id);

    if (allPages.length === 0) {
      res.json({ success: true, message: "No pages matched the filter.", upserted: 0, updated: 0, errors: [] });
      return;
    }

    const label = days ? `${filter} (${allPages.length} pages)` : `all (${allPages.length} pages)`;
    console.log(`Re-scoring AI citations for ${label}...`);

    const CHUNK_SIZE = 50;
    for (let start = 0; start < allPages.length; start += CHUNK_SIZE) {
      const chunk = allPages.slice(start, start + CHUNK_SIZE);
      const results = await batchProcess(
        chunk,
        async (page) => {
          const result = await scoreAiCitation(
            page.url,
            page.title,
            page.wordCount,
            page.excerpt,
          );
          if (!result) return null;
          await db
            .update(pagesTable)
            .set({ aiCitationScore: result.score, aiCitationReason: result.reason })
            .where(eq(pagesTable.id, page.id));
          return result;
        },
        { concurrency: 3, retries: 2 },
      );
      updated += results.filter(Boolean).length;
    }

    res.json({
      success: true,
      message: `AI citation analysis complete — scored ${updated} pages.`,
      upserted: 0,
      updated,
      errors: errors.slice(0, 10),
    });
  } catch (err) {
    console.error("AI rescore error:", err);
    res.status(500).json({
      success: false,
      message: `AI rescore failed: ${String(err)}`,
      upserted: 0,
      updated,
      errors: [String(err)],
    });
  }
});

// POST /sync/fix-titles — resolve relative URLs and re-scrape missing titles
router.post("/fix-titles", requireAdmin, async (_req, res) => {
  let updated = 0;
  try {
    const sitemapUrl = await getSetting("sitemapUrl");
    const origin = sitemapUrl ? new URL(sitemapUrl).origin : null;

    const untitled = await db
      .select()
      .from(pagesTable)
      .where(eq(pagesTable.title, ""))
      .orderBy(pagesTable.id);

    const untitledNull = await db
      .select()
      .from(pagesTable)
      .where(sql`${pagesTable.title} IS NULL`)
      .orderBy(pagesTable.id);

    const allUntitled = [...untitled, ...untitledNull];

    if (allUntitled.length === 0) {
      res.json({ success: true, message: "No untitled pages found.", upserted: 0, updated: 0, errors: [] });
      return;
    }

    console.log(`Fixing titles for ${allUntitled.length} pages...`);

    const CHUNK_SIZE = 50;
    for (let start = 0; start < allUntitled.length; start += CHUNK_SIZE) {
      const chunk = allUntitled.slice(start, start + CHUNK_SIZE);
      const results = await batchProcess(
        chunk,
        async (page) => {
          let url = page.url;
          if (!url.startsWith("http") && origin) {
            url = url.startsWith("/") ? origin + url : origin + "/" + url;
          }

          const needsUrlFix = url !== page.url;
          const meta = await scrapePageMeta(url);

          if (meta.title || needsUrlFix || meta.wordCount > 0) {
            const updates: Record<string, any> = {};
            if (needsUrlFix) updates.url = url;
            if (meta.title) updates.title = meta.title;
            if (meta.wordCount > 0) updates.wordCount = meta.wordCount;
            if (meta.excerpt) updates.excerpt = meta.excerpt;
            if (Object.keys(updates).length > 0) {
              await db.update(pagesTable).set(updates).where(eq(pagesTable.id, page.id));
              return true;
            }
          }
          return false;
        },
        { concurrency: 3, retries: 1 },
      );
      updated += results.filter(Boolean).length;
    }
    res.json({
      success: true,
      message: `Fixed titles for ${updated} of ${allUntitled.length} pages.`,
      upserted: 0,
      updated,
      errors: [],
    });
  } catch (err) {
    console.error("Fix titles error:", err);
    res.status(500).json({
      success: false,
      message: `Fix titles failed: ${String(err)}`,
      upserted: 0,
      updated,
      errors: [String(err)],
    });
  }
});

export default router;
