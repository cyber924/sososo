/**
 * Read-only adapter for Hub Cloud's public journal. Keep the legacy DISKMO
 * Firebase configuration and records completely independent of this feed.
 */
import type { Post, CategoryType } from '../types.js';
import { IMPORTED_EDITOR } from '../lib/seo.js';

export const HUBCLOUD_ORIGIN = 'https://hubcloud.co.kr';
export const HUBCLOUD_FIRESTORE = 'https://firestore.googleapis.com/v1/projects/studio-9240700230-1dd9a/databases/(default)/documents';
type HubCloudPost = Post & { updatedAt: string };
const PREFIX = 'hubcloud-';
const TTL = 60_000;
export const isHubCloudId = (id: string) => /^hubcloud-[1-9]\d{0,14}$/.test(id);

const CATEGORIES: Record<string, CategoryType> = {
  travel: '사회', food: '사회', life: '사회', product: '경제', golf: '스포츠',
};
const THEME_NAMES: Record<string, string> = {
  travel: '여행', food: '맛집·카페', life: '생활정보', product: '제품·라이프스타일', golf: '파크골프',
};

function iso(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
}
function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
function safeImageId(value: unknown): string {
  const id = text(value);
  return /^[A-Za-z0-9_-]{1,180}$/.test(id) ? id : '';
}
function decode(value: any): any {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue;
  if ('arrayValue' in value) return (value.arrayValue?.values || []).map(decode);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue?.fields || {}).map(([k,v]) => [k,decode(v)]));
  return null;
}
export function mapHubCloudDocument(document: any, now = Date.now()): HubCloudPost | null {
  if (!document || typeof document.name !== 'string' || !document.fields) return null;
  const pathId = document.name.split('/').at(-1) || '';
  // The source uses numeric document IDs. Never expose owner or private subcollections.
  if (!isHubCloudId(PREFIX + pathId)) return null;
  const d = Object.fromEntries(Object.entries(document.fields).map(([k,v]) => [k,decode(v)]));
  if (d.status !== 'published' || d.isPublished === false || d.visibility === 'private' || d.visibility === 'draft') return null;
  if (d.id != null && String(d.id) !== pathId) return null;
  const published = iso(d.published);
  if (!published || Date.parse(published) > now) return null;
  const title = text(d.title);
  if (!title || typeof d.content !== 'string') return null;
  let article: any;
  try { article = JSON.parse(d.content); } catch { return null; }
  if (!article || typeof article !== 'object' || !Array.isArray(article.sections)) return null;

  const parts: string[] = [];
  const append = (v: unknown) => { const s = text(v); if (s) parts.push(s); };
  append(article.intro);
  for (const section of article.sections) {
    if (!section || typeof section !== 'object') continue;
    append(section.heading);
    if (Array.isArray(section.paragraphs)) section.paragraphs.forEach(append);
    append(section.caption);
  }
  append(article.summary);
  const content = parts.join('\n\n');
  if (!content) return null;
  const cover = article.sections.map((s: any) => safeImageId(s?.imageId)).find(Boolean);
  const theme = text(d.theme);
  const tags = [...new Set([THEME_NAMES[theme] || theme, ...(Array.isArray(article.tags) ? article.tags.map(text) : [])].filter(Boolean))];
  return {
    id: PREFIX + pathId, title,
    excerpt: text(d.description) || text(article.description) || text(article.intro).slice(0, 220),
    content,
    category: CATEGORIES[theme] || '사회',
    imageUrl: cover ? HUBCLOUD_ORIGIN + '/api/hub/' + encodeURIComponent(cover) : '',
    author: IMPORTED_EDITOR,
    createdAt: published, updatedAt: iso(d.updated) || published,
    readTime: `${Math.max(1, Math.round(content.length / 450))} min read`,
    featured: false, views: Number.isFinite(d.views) ? Math.max(0, Number(d.views)) : 0,
    tags,
  };
}

function titleKey(title: string): string {
  return title.normalize('NFKC').trim().toLocaleLowerCase('ko-KR').replace(/\s+/g, ' ');
}
function dateOrder(post: Pick<Post, 'createdAt'>): number { return Date.parse(post.createdAt) || 0; }

/** Preserve every existing record and stable ID. Deduplicate only incoming records. */
export function mergePublicPosts<T extends {id: string; title: string; createdAt: string}>(legacy: T[], incoming: T[]): T[] {
  const ids = new Set(legacy.map(p => p.id));
  const titles = new Set(legacy.map(p => titleKey(p.title)));
  const unique: T[] = [];
  for (const post of [...incoming].sort((a,b) => dateOrder(b) - dateOrder(a))) {
    const key = titleKey(post.title);
    if (ids.has(post.id) || titles.has(key)) continue;
    ids.add(post.id); titles.add(key); unique.push(post);
  }
  return [...legacy, ...unique].sort((a,b) => dateOrder(b) - dateOrder(a));
}

async function requestHubCloud(path: string, body?: object): Promise<any> {
  const response = await fetch(HUBCLOUD_FIRESTORE + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? {'Content-Type':'application/json'} : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  // A private or missing individual article must not be served.
  if (!body && (response.status === 403 || response.status === 404)) return null;
  if (!response.ok) throw new Error('Hub Cloud Firestore HTTP ' + response.status);
  return response.json();
}

let cached: HubCloudPost[] | null = null;
let cachedAt = 0;
let pending: Promise<HubCloudPost[]> | null = null;

export async function getHubCloudPublicPosts(): Promise<HubCloudPost[]> {
  if (cached && Date.now() - cachedAt < TTL) return cached;
  if (!pending) {
    pending = (async () => {
      // Public Firestore permissions require this exact publication-status constraint.
      const result = await requestHubCloud(':runQuery', {
        structuredQuery: {
          from: [{ collectionId: 'hub4Posts' }],
          where: { fieldFilter: {field: {fieldPath: 'status'}, op: 'EQUAL', value: {stringValue: 'published'}} },
        },
      });
      if (!Array.isArray(result)) throw new Error('Unexpected Hub Cloud query response');
      const visible = result.map(row => mapHubCloudDocument(row?.document)).filter((p): p is HubCloudPost => p !== null);
      cached = visible;
      cachedAt = Date.now();
      return visible;
    })().finally(() => { pending = null; });
  }
  return pending;
}
export async function getHubCloudPost(id: string): Promise<HubCloudPost | null> {
  if (!isHubCloudId(id)) return null;
  const document = await requestHubCloud('/hub4Posts/' + encodeURIComponent(id.slice(PREFIX.length)));
  return mapHubCloudDocument(document);
}
