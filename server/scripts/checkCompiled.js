const fs = require('fs');
const s = fs.readFileSync(__dirname + '/served-hook.txt', 'utf8');
const fnStart = s.indexOf('useCareLingoTts({ language, slow })');
const nextFnStart = s.indexOf('function useWebSpeechSynthesis', fnStart);
const seg = s.slice(fnStart, nextFnStart);
const ret = seg.lastIndexOf('return {');
console.log('return:', seg.slice(ret, ret + 150));
