import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source = fs.readFileSync('frontend/src/utils/peekInteraction.ts', 'utf8');
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020}});
const {dismissPeekOnMove, keepsPeekOpen} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const origin = {x:100,y:100};
assert.equal(dismissPeekOnMove('image',origin,{x:108,y:100},true),false,'Image peeks tolerate small pointer jitter');
assert.equal(dismissPeekOnMove('image',origin,{x:118,y:100},true),false,'The movement boundary is inclusive');
assert.equal(dismissPeekOnMove('image',origin,{x:119,y:100},true),true,'Moving inside the image still dismisses it');
assert.equal(dismissPeekOnMove('image',origin,{x:100,y:119},false),true);
for(const type of ['text','code','url','rtf','file']) {
 assert.equal(dismissPeekOnMove(type,origin,{x:900,y:900},true),false,'Text peeks remain readable under the pointer');
 assert.equal(dismissPeekOnMove(type,origin,{x:119,y:100},false),true,'Leaving the text peek dismisses it');
 assert.equal(keepsPeekOpen(type,true),true,'Text peek wheel/click interactions stay local');
}
assert.equal(keepsPeekOpen('image',true),false,'Image wheel/click interactions dismiss it');
assert.equal(dismissPeekOnMove('image',null,origin,true),true);
assert.equal(dismissPeekOnMove('text',null,origin,false),true);
console.log('Peek interaction checks passed (image movement, jitter, text reading and dismissal boundaries)');
