const fs = require('fs');
const s = fs.readFileSync(__dirname + '/../../client/src/hooks/useCareLingoVoice.js', 'utf8');
const fnStart = s.indexOf('export function useCareLingoTts');
const retIdx = s.indexOf('return { speaking, stop: stopAll');
const nextFn = s.indexOf('function useWebSpeechSynthesis');
console.log('fnStart:', fnStart, '| retIdx:', retIdx, '| nextFn:', nextFn);
console.log('return inside useCareLingoTts:', retIdx > fnStart && retIdx < nextFn);
// Check the Vite-served module for errors
