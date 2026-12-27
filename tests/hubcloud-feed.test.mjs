import test from 'node:test';
import assert from 'node:assert/strict';
import { mapHubCloudDocument, mergePublicPosts, getHubCloudPublicPosts, getHubCloudPost, isHubCloudId } from '../src/server/hubcloud-feed.ts';

const fixedNow = Date.parse('2026-12-27T00:00:00Z');
const value = x => typeof x === 'number' ? {integerValue:String(x)} : {stringValue:x};
function doc(id=72, override={}) {
  const fields = {
    id, title:'새로운 여행 이야기', status:'published', theme:'travel',
    published:'2026-12-26T23:00:00Z', updated:'2026-12-26T23:01:00Z',
    description:'원본 요약', owner:'private-owner-uid',
    content: JSON.stringify({intro:'원본 도입',sections:[{heading:'여행 안내',paragraphs:['본문 첫 문단','본문 두 번째 문단'],imageId:'asset_123',caption:'원본 설명'}],summary:'원본 결론',tags:['제주','여행']}),
    ...override,
  };
  return {name:'projects/p/databases/(default)/documents/hub4Posts/'+id, fields:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,value(v)]))};
}
test('Hub Cloud public article normalized without private fields', () => {
  const p = mapHubCloudDocument(doc(), fixedNow);
  assert.equal(p.id,'hubcloud-72');
  assert.equal(p.category,'사회');
  assert.equal(p.imageUrl,'https://hubcloud.co.kr/api/hub/asset_123');
  assert.equal(p.createdAt,'2026-12-26T23:00:00.000Z');
  assert.equal(p.excerpt,'원본 요약');
  assert.match(p.content,/원본 도입\n\n여행 안내\n\n본문 첫 문단\n\n본문 두 번째 문단\n\n원본 설명\n\n원본 결론/);
  assert.deepEqual(p.tags,['여행','제주']);
  assert.equal(p.author,'허브클라우드 에디터');
  assert.ok(!('owner' in p));
});
test('private, drafts, deleted, scheduled, future and corrupt documents never enter feed',()=>{
  for(const status of ['draft','reserved','generating','deleted','failed','']) assert.equal(mapHubCloudDocument(doc(72,{status}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc(72,{published:'2026-12-28T00:00:00Z'}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc(72,{published:''}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc(72,{visibility:'private'}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc(72,{content:'broken JSON'}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc(72,{id:999}),fixedNow),null);
  assert.equal(mapHubCloudDocument(doc('invalid'),fixedNow),null);
  assert.equal(isHubCloudId('hubcloud-72'),true);
  assert.equal(isHubCloudId('hubcloud-../private'),false);
});
test('theme mapping preserves the existing menu',()=>{
  const expected={travel:'사회',food:'사회',life:'사회',product:'경제',golf:'스포츠'};
  for(const [theme,category] of Object.entries(expected)) assert.equal(mapHubCloudDocument(doc(72,{theme}),fixedNow).category,category);
});
test('merging retains all 46 existing records and unique identifiers, removes incoming duplicate titles only',()=>{
  const legacy=Array.from({length:46},(_,i)=>({id:'old'+i,title:'기존 '+i,createdAt:'2026-10-18T00:00:00Z',content:'기존 본문 '+i}));
  const p={id:'hubcloud-72',title:'신규 기사',createdAt:'2026-12-26T00:00:00Z',content:'원문'};
  const incoming=[p,{...p},{...p,id:'hubcloud-73',title:' 기존 0 '},{...p,id:'hubcloud-74',title:'다른 기사',createdAt:'2026-12-25T00:00:00Z'}];
  const merged=mergePublicPosts(legacy,incoming);
  assert.equal(merged.length,48);
  assert.deepEqual(merged.filter(x=>x.id.startsWith('old')),legacy);
  assert.equal(merged[0],p); assert.equal(merged[1].id,'hubcloud-74');
});
test('API uses a read-only published query and direct detail lookup, never exposing unpublished records',async()=>{
  const orig=globalThis.fetch; const calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push([url, options]);
    if(url.endsWith(':runQuery'))return Response.json([{document:doc(72,{published:'2026-10-20T00:00:00Z'})},{document:doc(73,{status:'draft'})}]);
    if(url.endsWith('/72'))return Response.json(doc(72,{published:'2026-10-20T00:00:00Z'}));
    return new Response(null,{status:403});
  };
  try {
    const list=await getHubCloudPublicPosts();
    assert.equal(list.length,1);
    const body=JSON.parse(calls[0][1].body);
    assert.equal(body.structuredQuery.from[0].collectionId,'hub4Posts');
    assert.deepEqual(body.structuredQuery.where.fieldFilter,{field:{fieldPath:'status'},op:'EQUAL',value:{stringValue:'published'}});
    assert.equal((await getHubCloudPost('hubcloud-72')).id,'hubcloud-72');
    assert.equal(await getHubCloudPost('hubcloud-73'),null);
    assert.equal(await getHubCloudPost('legacy-1'),null);
    assert.equal(calls.length,3);
  } finally { globalThis.fetch=orig; }
});
