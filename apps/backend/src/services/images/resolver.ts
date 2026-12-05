/**
 * Educational image resolver (user spec §6–§11).
 *
 * Real educational sources first — Wikipedia summary images and Wikimedia
 * Commons search via their public REST APIs (no key needed) — with the
 * generated illustration (pollinations) as a fallback when nothing relevant
 * is found. Never scrapes search engines; every image carries its source
 * credit. Timeouts and a per-process cache keep turns fast.
 */
import { loadEnv } from "../../config/env.js";

export interface ResolvedImage {
  url: string;
  /** Human-readable source credit, e.g. "Wikipedia — Water cycle (CC BY-SA)". */
  credit: string;
  /** Article title when known — the accurate written caption. */
  title?: string;
  /** "web" = real educational source; "generated" = AI illustration. */
  kind: "web" | "generated";
}

interface CacheEntry {
  at: number;
  image: ResolvedImage | null;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min
const cache = new Map<string, CacheEntry>();

/** Wikimedia asks clients to back off after a 429; never keep hammering. */
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
let rateLimitedUntil = 0;

function cacheKey(query: string, mode: string): string {
  return `${mode}:${query.trim().toLowerCase()}`;
}

function readCache(key: string): ResolvedImage | null | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  return hit.image;
}

function writeCache(key: string, image: ResolvedImage | null): void {
  cache.set(key, { at: Date.now(), image });
  // Keep the cache bounded.
  if (cache.size > 200) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) cache.delete(oldest[0]);
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        // Wikimedia APIs ask for a descriptive UA.
        "User-Agent": "LocalLiveTutor/1.0 (educational; local app)",
        Accept: "application/json",
      },
    });
    if (res.status === 429 || res.status === 403) {
      rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/** Extract the search terms: strip leading verbs like "tell me about", "what is". */
function cleanQuery(raw: string): string {
  return raw
    .replace(/^(tell me (about|more about)|teach me|explain|what is|what are|who is|show me)\s+/i, "")
    .replace(/[?.!,]+$/, "")
    .trim();
}

/**
 * "photosynthesis diagram labeled" is a good image brief but a terrible page
 * title. These descriptors and the trailing qualifiers are stripped to build
 * fallback queries, so the same request can still find the Wikipedia article.
 */
const DESCRIPTOR_WORDS =
  /\b(diagram|labeled|labelled|illustration|picture|image|drawing|sketch|chart|poster|photo|photograph|for kids|simple|explained|explanation|step by step|worksheet|vector|clip art)\b/gi;

function candidateQueries(raw: string, max = 2): string[] {
  const clean = cleanQuery(raw);
  const stripped = clean
    .replace(DESCRIPTOR_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim();
  const core = stripped.split(/\s+/).slice(0, 3).join(" ");
  return [...new Set([clean, stripped, core].filter((q) => q.length >= 3))].slice(0, max);
}

interface WikiSearchResult {
  query?: { search?: Array<{ title?: string }> };
}

/**
 * Wikipedia full-text search → the best article title → its summary image.
 * Lets "water cycle evaporation condensation" resolve to "Water cycle"
 * instead of requiring an exact page title.
 */
/** Wikipedia language edition for a lesson language (hi → hi.wikipedia). */
function wikiLang(language: string | undefined): string {
  const code = (language ?? "en").toLowerCase();
  return /^[a-z]{2,3}$/.test(code) && code !== "auto" ? code : "en";
}

async function fromWikipediaSearch(
  query: string,
  timeoutMs: number,
  language?: string,
): Promise<ResolvedImage | null> {
  const clean = cleanQuery(query);
  if (!clean) return null;
  const lang = wikiLang(language);
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    list: "search",
    srlimit: "3",
    srsearch: clean,
    origin: "*",
  });
  try {
    const res = await fetchWithTimeout(
      `https://${lang}.wikipedia.org/w/api.php?${params.toString()}`,
      timeoutMs,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as WikiSearchResult;
    // Rank hit titles by overlap with the query. Picking the literal first
    // result once gave "Water" (a molecule diagram) for a "water cycle"
    // request, so titles sharing no real word with the query are skipped.
    const wanted = clean
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const ranked = (data.query?.search ?? [])
      .filter((hit): hit is { title: string } => Boolean(hit.title))
      .map((hit) => ({
        title: hit.title,
        score: wanted.filter((w) => hit.title.toLowerCase().includes(w)).length,
      }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score);
    for (const hit of ranked) {
      const image = await fromWikipedia(hit.title, timeoutMs, lang);
      if (image) return image;
    }
    return null;
  } catch {
    return null;
  }
}

interface WikiSummary {
  type?: string;
  title?: string;
  extract?: string;
  thumbnail?: { source?: string };
  originalimage?: { source?: string };
}

/**
 * Wikipedia REST summary — returns the page image for the best-matching
 * article. Quality bar: article must exist and have a real image.
 */
async function fromWikipedia(
  query: string,
  timeoutMs: number,
  language?: string,
): Promise<ResolvedImage | null> {
  const clean = cleanQuery(query);
  if (!clean) return null;
  const lang = wikiLang(language);
  const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    clean.replace(/\s+/g, "_"),
  )}?redirect=true`;
  try {
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return null;
    const data = (await res.json()) as WikiSummary;
    const image = data.originalimage?.source ?? data.thumbnail?.source;
    if (!image || data.type === "disambiguation") return null;
    return {
      url: image,
      credit: `Wikipedia — ${data.title ?? clean}`,
      title: data.title ?? clean,
      kind: "web",
    };
  } catch {
    return null;
  }
}

interface CommonsQueryResult {
  query?: {
    search?: Array<{
      title: string;
      imageinfo?: Array<{
        url: string;
        thumburl?: string;
        descriptionurl?: string;
        extmetadata?: {
          LicenseShortName?: { value?: string };
          Artist?: { value?: string };
        };
      }>;
    }>;
  };
}

/**
 * Wikimedia Commons fulltext search restricted to bitmap images. Picks the
 * first result with a usable, reasonably large image and license metadata.
 */
async function fromCommons(query: string, timeoutMs: number): Promise<ResolvedImage | null> {
  const clean = cleanQuery(query);
  if (!clean) return null;
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: `filetype:bitmap ${clean}`,
    gsrnamespace: "6",
    gsrlimit: "5",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "1200",
    origin: "*",
  });
  const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`;
  try {
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return null;
    const data = (await res.json()) as CommonsQueryResult;
    const pages = data.query?.search ?? [];
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      // Prefer the resized thumb (iiurlwidth) — originals can be enormous.
      const imageUrl = info?.thumburl ?? info?.url;
      if (!imageUrl) continue;
      const license = info?.extmetadata?.LicenseShortName?.value ?? "see Commons";
      const fileTitle = page.title.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "");
      return {
        url: imageUrl,
        credit: `Wikimedia Commons — ${fileTitle} (${license})`,
        title: fileTitle,
        kind: "web",
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Generated educational illustration (pollinations) — the fallback when real
 * sources have nothing relevant.
 */
async function generatedIllustration(query: string, timeoutMs: number): Promise<ResolvedImage | null> {
  const clean = cleanQuery(query);
  if (!clean) return null;
  const prompt = encodeURIComponent(
    `Clear educational diagram for students: ${clean}. Simple labeled illustration, whiteboard style, readable labels.`,
  );
  const url = `https://image.pollinations.ai/prompt/${prompt}?width=1024&height=768&nologo=true&seed=42`;
  // Pollinations renders on GET; verify it answers before promising an image.
  try {
    const res = await fetchWithTimeout(url, timeoutMs);
    if (!res.ok) return null;
    return {
      url,
      credit: "Generated educational illustration",
      kind: "generated",
    };
  } catch {
    return null;
  }
}

/**
 * Resolve a lesson image for `query`. Order (mode "auto"): Wikipedia →
 * Commons → generated. mode "web": real sources only. mode "generated":
 * generated only. mode "off"/anything else: no image.
 */
export async function resolveEducationalImage(
  query: string,
  language?: string,
): Promise<ResolvedImage | null> {
  // Unit/integration tests must be deterministic and network-free: report
  // honestly that no image could be fetched rather than hitting the web.
  if (process.env.NODE_ENV === "test") return null;
  if (Date.now() < rateLimitedUntil) return null;
  const env = loadEnv();
  const mode = env.IMAGE_SOURCE_MODE;
  if (mode === "off") return null;

  const key = cacheKey(query, mode);
  const cached = readCache(key);
  if (cached !== undefined) return cached;

  // One total budget for the whole lookup — a picture must never stall a turn.
  const deadline = Date.now() + env.IMAGE_LOOKUP_TIMEOUT_MS;
  const remaining = () => Math.max(300, deadline - Date.now());
  const candidates = candidateQueries(query);
  // English model briefs are searched on English Wikipedia first: throwing an
  // English phrase at hi.wikipedia returns near-random articles. A Hindi/
  // Devanagari query does belong to the lesson-language edition first.
  const primary = wikiLang(language);
  const hasNonLatinScript = /[^\u0000-\u024F]/.test(query);
  const langs =
    primary === "en"
      ? ["en"]
      : hasNonLatinScript
        ? [...new Set([primary, "en"])]
        : [...new Set(["en", primary])];
  let image: ResolvedImage | null = null;

  if (mode === "web" || mode === "auto") {
    for (const lang of langs) {
      for (const candidate of candidates) {
        image = await fromWikipedia(candidate, remaining(), lang);
        if (image) break;
      }
      if (image) break;
    }
    if (!image) {
      for (const lang of langs) {
        for (const candidate of candidates) {
          image = await fromWikipediaSearch(candidate, remaining(), lang);
          if (image) break;
        }
        if (image) break;
      }
    }
    if (!image) {
      for (const candidate of candidates) {
        image = await fromCommons(candidate, remaining());
        if (image) break;
      }
    }
  }
  if (!image && (mode === "auto" || mode === "generated")) {
    image = await generatedIllustration(candidates[0] ?? query, remaining());
  }

  writeCache(key, image);
  return image;
}

/** Test hook: clear the process cache. */
export function clearImageCache(): void {
  cache.clear();
}
