const fs = require('fs');
const path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'src', 'pages', 'patient', 'ReceptionistPage.jsx'), 'utf8');
// Find speakReply call and useCareLingoTts initialisation
const call = s.indexOf('speakReply(result.reply');
const init = s.indexOf('useCareLingoTts(');
console.log('useCareLingoTts init:', s.slice(init, init + 60));
console.log('speakReply call:', s.slice(call - 20, call + 60));
// Check language value at init
const langState = s.indexOf('const [language');
// Check where the voice mode toggle interacts
const vmToggle = s.indexOf('Voice replies');
console.log('toggle:', s.slice(vmToggle - 100, vmToggle + 100));
