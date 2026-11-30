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

let measured;
const fitting = createPeekContentLoader(read);
assert.equal(await fitting.load(clip('fits','text'), complete => {
 measured = complete.content;
 return false;
}),null,'Fitting complete text does not open a peek');
assert.equal(measured,body,'Eligibility receives the complete text, never the abbreviated preview');
assert.equal((await fitting.load(clip('overflows','text'), complete => complete.content === body)).id,'overflows','Overflowing complete text is accepted');
const delayed = new Map();let eligibilityCalls=0;
const cancelled = createPeekContentLoader(id=>new Promise(resolve=>delayed.set(id,resolve)));
const stale = cancelled.load(clip('stale','text'),()=>{eligibilityCalls++;return true;});cancelled.cancel();delayed.get('stale')(clip('stale','text','late',4));
assert.equal(await stale,null);assert.equal(eligibilityCalls,0,'Cancelled loads never measure a stale row');
console.log('Compact peek eligibility checks passed (complete text, fitting rows, overflow and cancellation)');

const compactSource = fs.readFileSync('frontend/src/utils/compactPeek.ts','utf8');
const compactModule = ts.transpileModule(compactSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}});
const {formatCompactText} = await import(`data:text/javascript;base64,${Buffer.from(compactModule.outputText).toString('base64')}`);
assert.equal(formatCompactText('one\n\rtwo\tthree'),'one two three','Multiline content is measured as the row displays it');
assert.equal(formatCompactText('  A😀B  '),'  A😀B  ','Ordinary whitespace and Unicode remain intact');
