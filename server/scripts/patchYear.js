// Patch script: add suggestedYear helper and use it at both year-suggestion sites
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'routes', 'ai.js');
let s = fs.readFileSync(file, 'utf8');

if (!s.includes('function suggestedYear')) {
  const helper = [
    '',
    'function suggestedYear(statedYear) {',
    '  const now = new Date();',
    '  // Malaysia = UTC+8',
    '  const malaysiaYear = new Date(now.getTime() + 8 * 3600 * 1000).getUTCFullYear();',
    '  const next = Number(statedYear) + 1;',
    '  return next >= malaysiaYear ? next : malaysiaYear;',
    '}',
    '',
  ].join('\n');
  s = s.replace('const router = express.Router();', 'const router = express.Router();' + helper);
}

s = s.split('parsed.statedYear + 1').join('suggestedYear(parsed.statedYear)');
s = s.split('actionResult.statedYear + 1').join('suggestedYear(actionResult.statedYear)');

fs.writeFileSync(file, s);
console.log('helper:', s.includes('function suggestedYear'), '| uses:', (s.match(/suggestedYear\(/g) || []).length);
