import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const {outputText}=ts.transpileModule(fs.readFileSync('frontend/src/utils/cardInteraction.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}});
const {cardClickAction}=await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
for(const singleClickPaste of [false,true])for(const modified of [false,true]){
 assert.equal(cardClickAction(false,modified,singleClickPaste),'select','Header, footer and borders only select');
 assert.equal(cardClickAction(false,modified,singleClickPaste,true),'none','Double-clicking card chrome never pastes');
 assert.equal(cardClickAction(true,modified,singleClickPaste),modified||!singleClickPaste?'select':'paste','Content preserves configured click mode and modifier selection');
 assert.equal(cardClickAction(true,modified,singleClickPaste,true),!modified&&!singleClickPaste?'paste':'none','Only an unmodified content double-click can paste in double-click mode');
}
console.log('Full card click checks passed (chrome, content, click modes, double clicks and modifier selection)');
