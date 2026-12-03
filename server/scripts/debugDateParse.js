const fs = require('fs');
const s = fs.readFileSync('C:/Users/user/OneDrive/Desktop/MedSpeak/server/routes/ai.js', 'utf8');
console.log('line 363:', JSON.stringify(s.split('\n')[362].slice(0, 50)));
console.log('finalReply line:', JSON.stringify(s.split('\n').find(l => l.includes('let finalReply')).slice(0, 50)));
// Also parse the file to see if the else-branch scope is broken — use new Function
try {
  new Function(s);
  console.log('syntax OK');
} catch (e) {
  console.log('SYNTAX ERROR:', e.message);
}
