require('dotenv').config();
require('../firebaseAdmin').initAdmin();
const { getAuth } = require('../firebaseAdmin');
(async () => {
  const a = getAuth();
  const r = await a.listUsers(100);
  const test = r.users.filter(u => /^(s4_|s3_|t1_|agentic|orch_|agx_|ag2_|s2_|dbg|legacy|wf_|wfc_|mp_|mc[123]_)/i.test(u.email || ''));
  console.log('deleting', test.length, 'probe accounts');
  for (const u of test) { await a.deleteUser(u.uid).catch(e => console.log('skip', u.email, e.code)); }
  console.log('done');
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
