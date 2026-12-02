// Verify speech normalisation summaries per language
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { appointmentSummary, spokenDate, spokenTime } = require('../services/speechText');
['en', 'ms', 'ta', 'zh'].forEach((l) => {
  console.log(l + ':', appointmentSummary({ hospitalName: 'Hospital Sejahtera (DEMO)', confirmedDateIso: '2026-12-20', time: '14:30', department: 'Cardiology', doctorName: 'Dr. Lim Wei Ming', reference: 'HS-2026-88412' }, l));
});
console.log('date test:', spokenDate('2026-12-20', 'ta'), '|', spokenTime('14:30', 'zh'));
process.exit(0);
