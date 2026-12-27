import test from 'node:test';
import assert from 'node:assert/strict';
import { homeSeo, articleSeo, missingSeo, IMPORTED_EDITOR } from '../src/lib/seo.ts';

const site='https://diskmo.co.kr';
const article={id:'hubcloud-76',title:'미술관 전시 & 여행',excerpt:'기사 요약',imageUrl:'https://hubcloud.co.kr/api/hub/example',author:IMPORTED_EDITOR,category:'사회',createdAt:'2026-12-23T01:36:52Z',updatedAt:'2026-12-23T01:36:52Z'};
const val=(s,k)=>s.metas.find(m=>m.key===k)?.value;
test('home has unique title, description, canonical, OG/Twitter image and organization schema',()=>{
 const seo=homeSeo(site);
 assert.equal(seo.canonical,site);
 assert.equal(val(seo,'og:type'),'website');
 assert.equal(val(seo,'og:image'),site+'/pound-social.png');
 assert.equal(val(seo,'twitter:image'),val(seo,'og:image'));
 assert.equal(new Set(seo.metas.map(m=>m.key)).size,seo.metas.length);
 assert.equal(seo.schemas[0].data['@type'],'NewsMediaOrganization');
});
test('detail has one correct share image, canonical, dates and matching editor schema',()=>{
 const seo=articleSeo(site,article);
 assert.equal(seo.canonical,site+'/blog/hubcloud-76');
 assert.equal(val(seo,'og:url'),seo.canonical);
 assert.equal(val(seo,'og:image'),article.imageUrl);
 assert.equal(val(seo,'twitter:image'),article.imageUrl);
 assert.equal(val(seo,'og:type'),'article');
 assert.equal(new Set(seo.metas.map(m=>m.key)).size,seo.metas.length);
 assert.equal(seo.schemas[0].data.author.name,'디스크모 에디터');
 assert.equal(seo.schemas[0].data.datePublished,article.createdAt);
 assert.equal(seo.schemas[0].data.image,article.imageUrl);
 assert.equal(seo.schemas[1].data.itemListElement[1].item,seo.canonical);
});
test('existing article byline preserved and coverless articles have fallback OG image',()=>{
 const seo=articleSeo(site,{...article,id:'old-1',author:'기존 작성자',imageUrl:''});
 assert.equal(seo.schemas[0].data.author.name,'기존 작성자');
 assert.equal(val(seo,'og:image'),site+'/pound-social.png');
});
test('missing article has no canonical/structured data and noindex',()=>{
 const seo=missingSeo();
 assert.equal(seo.canonical,null);
 assert.equal(seo.schemas.length,0);
 assert.equal(val(seo,'robots'),'noindex, follow');
});
