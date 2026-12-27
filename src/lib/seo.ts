/** Shared server/client metadata, so direct links and SPA navigation agree. */
import type { Post } from '../types.js';

export const SITE_NAME = '소소한 웹진';
export const HOME_TITLE = `${SITE_NAME} | diskmo.co.kr - 깊이 있는 에디토리얼`;
export const HOME_DESCRIPTION = `${SITE_NAME}은 전문적인 내용과 지식을 깊이 있게 전하는 프리미엄 명품 에디토리얼 웹진 서비스입니다.`;
export const IMPORTED_EDITOR = '디스크모 에디터';

type Meta = { attr: 'name' | 'property'; key: string; value: string };
type Schema = { id: string; data: Record<string, unknown> };
export type Seo = { title: string; canonical: string | null; metas: Meta[]; schemas: Schema[] };
const name = (key: string, value: string): Meta => ({attr:'name',key,value});
const property = (key: string, value: string): Meta => ({attr:'property',key,value});
function social(title: string, description: string, url: string, image: string, type: 'website'|'article'): Meta[] {
  return [
    name('description', description), name('robots', 'index, follow'),
    property('og:type',type), property('og:title',title), property('og:description',description),
    property('og:url',url), property('og:image',image), property('og:site_name',SITE_NAME),
    property('og:locale','ko_KR'),
    name('twitter:card','summary_large_image'), name('twitter:title',title),
    name('twitter:description',description), name('twitter:image',image),
  ];
}
export function homeSeo(site: string): Seo {
  return {title:HOME_TITLE,canonical:site,metas:social(HOME_TITLE,HOME_DESCRIPTION,site,`${site}/pound-social.png`,'website'),
    schemas:[{id:'seo-organization',data:{'@context':'https://schema.org','@type':'NewsMediaOrganization',name:SITE_NAME,url:site,description:HOME_DESCRIPTION,inLanguage:'ko-KR'}}]};
}
export function articleSeo(site: string, post: Pick<Post,'id'|'title'|'excerpt'|'subTitle'|'imageUrl'|'createdAt'|'updatedAt'|'author'> & {category:string}): Seo {
  const canonical = `${site}/blog/${encodeURIComponent(post.id)}`;
  const description = post.excerpt || post.subTitle || `${SITE_NAME} 프리미엄 에디토리얼 칼럼`;
  const image = post.imageUrl || `${site}/pound-social.png`;
  const modified = post.updatedAt || post.createdAt;
  return {
    title:`${post.title} | ${SITE_NAME}`, canonical,
    metas:[...social(post.title,description,canonical,image,'article'),
      ...(post.createdAt?[property('article:published_time',post.createdAt)]:[]),
      ...(modified?[property('article:modified_time',modified)]:[])],
    schemas:[
      {id:'seo-blog-posting',data:{'@context':'https://schema.org','@type':'BlogPosting',headline:post.title,description,image,
        ...(post.createdAt?{datePublished:post.createdAt}:{}),...(modified?{dateModified:modified}:{}),
        mainEntityOfPage:{'@type':'WebPage','@id':canonical},
        author:{'@type':post.author===IMPORTED_EDITOR?'Organization':'Person',name:post.author || SITE_NAME},
        publisher:{'@type':'Organization',name:SITE_NAME,url:site},articleSection:post.category,inLanguage:'ko-KR'}},
      {id:'seo-breadcrumb',data:{'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[
        {'@type':'ListItem',position:1,name:'홈',item:site},
        {'@type':'ListItem',position:2,name:post.title,item:canonical},
      ]}},
    ],
  };
}
export function missingSeo(): Seo {
  return {title:`글을 찾을 수 없습니다 | ${SITE_NAME}`,canonical:null,metas:[
    name('description','요청하신 게시글이 존재하지 않거나 삭제되었습니다.'),name('robots','noindex, follow'),
  ],schemas:[]};
}
export function applySeo(seo: Seo) {
  document.title = seo.title;
  // Remove route-owned metadata (including a legacy duplicate OG image).
  document.head.querySelectorAll('meta[name="description"],meta[name="robots"],meta[property^="og:"],meta[property^="article:"],meta[name^="twitter:"],link[rel="canonical"],script#seo-organization,script#seo-blog-posting,script#seo-breadcrumb').forEach(el=>el.remove());
  if (seo.canonical) {
    const link = document.createElement('link');
    link.rel = 'canonical'; link.href = seo.canonical; document.head.appendChild(link);
  }
  for (const meta of seo.metas) {
    const el = document.createElement('meta');
    el.setAttribute(meta.attr,meta.key); el.content = meta.value; document.head.appendChild(el);
  }
  for (const schema of seo.schemas) {
    const el = document.createElement('script');
    el.type='application/ld+json'; el.id=schema.id; el.textContent=JSON.stringify(schema.data);
    document.head.appendChild(el);
  }
}
