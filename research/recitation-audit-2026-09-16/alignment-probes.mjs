import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { QuranTranscriptAligner, referenceWordKey } from '../../app/app/recitation-alignment.ts';
const pageWords = (p) => JSON.parse(readFileSync(new URL(`../../app/public/quran-pages-v1/${p}.json`, import.meta.url))).words.filter(w => w.charType === 'word');
const text = words => words.map(w => w.text).join(' ');
const final = (a, words, id) => a.update({ utteranceId:id, text:Array.isArray(words)?text(words):words, isFinal:true });
const compact = s => ({confirmed:s.confirmedWordKeys.length, matched:s.matchedWordKeys, next:s.nextWordKey, issue:s.issue, ignored:s.ignoredTokenCount, uncertain:s.uncertain});
const repeated = new QuranTranscriptAligner(pageWords(1));
final(repeated, 'بسم الله الرحمن الرحيم', 'start');
const misattributed = final(repeated, 'بسم الله الرحمن العظيم', 'repeat');
assert.equal(misattributed.issue.wordKey, '1:2:1');
console.log('wrong word while repeating', JSON.stringify(compact(misattributed)));
const endPage = pageWords(604);
const crossing = new QuranTranscriptAligner(endPage);
final(crossing, endPage.filter(w=>w.chapterId===112), 's112');
const chapterOpening = final(crossing, 'بسم الله الرحمن الرحيم قل أعوذ برب الفلق', 's113');
assert.equal(chapterOpening.matchedWordKeys.length, 0);
assert.equal(chapterOpening.nextWordKey, '113:1:1');
console.log('basmala between surahs', JSON.stringify(compact(chapterOpening)));
const beforeBoundary = pageWords(1).slice(-4);
const afterBoundary = pageWords(2).slice(0,5);
const boundary = new QuranTranscriptAligner(beforeBoundary);
const boundaryTranscript = [...beforeBoundary,...afterBoundary];
console.log('page boundary final before reference fetch', JSON.stringify(compact(final(boundary,boundaryTranscript,'boundary'))));
boundary.addReferenceWords(afterBoundary);
console.log('page boundary after reference fetch',JSON.stringify(compact(boundary.getSnapshot())));
console.log('page boundary same final replay',JSON.stringify(compact(final(boundary,boundaryTranscript,'boundary'))));
assert.equal(boundary.getSnapshot().confirmedWordKeys.length, 4);
assert.equal(boundary.getSnapshot().ignoredTokenCount, 5);
if (!process.argv.includes('--sweep')) process.exit(0);
const failures = [];
let repeatCases = 0;
for(let page=1;page<=604 && failures.length<12;page++){
 const words=pageWords(page);
 for(let cursor=3;cursor<words.length && failures.length<12;cursor++) {
  for(let back=3;back<=Math.min(8,cursor) && failures.length<12;back++) {
   const a=new QuranTranscriptAligner(words.slice(Math.max(0,cursor-8),cursor+8));
   final(a, words.slice(Math.max(0,cursor-8),cursor),'initial');
   const s=final(a,words.slice(cursor-back,cursor),'repeat');
   repeatCases++;
   if(s.uncertain) failures.push({page,cursor:referenceWordKey(words[cursor]),phrase:text(words.slice(cursor-back,cursor)),...compact(s)});
  }
 }
}
console.log('exact nearby repeated phrase sweep',JSON.stringify({repeatCases, failures},null,2));
