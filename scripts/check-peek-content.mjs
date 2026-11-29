import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source = fs.readFileSync('frontend/src/utils/peekContent.ts', 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020}});
const {loadPeekContent, createPeekContentLoader} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const clip = (id,type,content='',count=10000) => ({id,clip_type:type,content,preview:'abbreviated',content_length:count});
const body = '  Full text with whitespace preserved.\n'.repeat(300)+'LAST-LINE  ';
const calls=[];
const read=async id=>{calls.push(id);return clip(id,'text',body,Array.from(body).length);};
for(const type of ['text','code','url','rtf']) {
 const full = await loadPeekContent(clip(type,type),read);
 assert.equal(full.content,body,'The complete body is returned without a display-length cap');
}
assert.equal(calls.length,4);
await loadPeekContent(clip('partial','text','partial',10000),read);assert.equal(calls.length,5,'Partial content is fetched again');
const unicode=clip('unicode','text','A😀B',3);assert.equal(await loadPeekContent(unicode,read),unicode);assert.equal(calls.length,5,'Unicode character counts do not cause redundant reads');
for(const type of ['image','file']) {const item=clip(type,type);assert.equal(await loadPeekContent(item,read),item);}
assert.equal(calls.length,5,'Text loading does not fetch full images or file payloads');
const pending=new Map();const loader=createPeekContentLoader(id=>new Promise(resolve=>pending.set(id,resolve)));
const a=loader.load(clip('a','text')),b=loader.load(clip('b','text'));
pending.get('b')(clip('b','text','new',3));assert.equal((await b).id,'b');
pending.get('a')(clip('a','text','old',3));assert.equal(await a,null,'A late response cannot replace the newer peek');
const dismissed=loader.load(clip('dismissed','text'));loader.cancel();pending.get('dismissed')(clip('dismissed','text','late',4));assert.equal(await dismissed,null,'A dismissed peek never reopens after loading');
await assert.rejects(loadPeekContent(clip('missing','text'),async()=>{throw new Error('not found');}),/not found/,'Read errors are not disguised as successful truncated previews');
console.log('Peek content checks passed (complete bodies, Unicode, payload scope, races, cancellation and errors)');
