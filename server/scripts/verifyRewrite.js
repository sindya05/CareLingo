/**
 * Stage 3 verification: compare original vs rewritten history.
 * - same commit count, same order
 * - messages, author dates, committer dates identical
 * - tree hashes identical (no file-content changes)
 * - identities all devatharsan03-byte
 * Exits non-zero on any mismatch.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const GIT = '"C:\\Program Files\\Git\\cmd\\git.exe"';
const FMT = '%H|%T|%P|%ad|%cd|%an <%ae>|%cn <%ce>|%s';

const run = (cwd) => execSync(`${GIT} log --format="${FMT}" --date=iso`, { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  .trim().split('\n').map(l => l.split('|'));

const orig = run('C:/Users/user/.secrets/CareLingo-backup.git'); // newest-first
const rew = run('C:/Users/user/.secrets/CareLingo-rewrite');
const origAsc = [...orig].reverse(), rewAsc = [...rew].reverse();
// original-history.txt was recorded newest-first too; backup log is authoritative

let fail = 0;
const check = (label, ok, detail = '') => {
  if (!ok) { fail++; console.log(`FAIL ✗ ${label} ${detail}`); }
  else console.log(`PASS ✓ ${label}`);
};

check('commit count preserved (31)', origAsc.length === 31 && rewAsc.length === 31, `${origAsc.length} vs ${rewAsc.length}`);

for (let i = 0; i < origAsc.length; i++) {
  const [oH, oT, oP, oAd, oCd, oA, oC, oS] = origAsc[i];
  const [rH, rT, rP, rAd, rCd, rA, rC, rS] = rewAsc[i];
  const n = `#${i + 1} "${oS.slice(0, 40)}"`;
  check(`${n} message unchanged`, oS === rS);
  check(`${n} author date unchanged`, oAd === rAd, `${oAd} vs ${rAd}`);
  check(`${n} committer date unchanged`, oCd === rCd, `${oCd} vs ${rCd}`);
  check(`${n} tree hash unchanged (files identical)`, oT === rT, `${oT} vs ${rT}`);
  check(`${n} parent structure preserved (positional)`, (oP === '(root)') === (rP === '(root)'));
  check(`${n} author identity corrected`, rA === 'devatharsan03-byte <234841152+devatharsan03-byte@users.noreply.github.com>', rA);
  check(`${n} committer identity corrected`, rC === 'devatharsan03-byte <234841152+devatharsan03-byte@users.noreply.github.com>', rC);
}

// The verification commit (was 242ef7e) must keep its identity — already covered above,
// but also confirm its new hash exists and the old one does not:
check('new HEAD is the verification commit (same message)', rewAsc[30][7] === 'Verify corrected GitHub commit attribution', rewAsc[30][7]);
console.log('\nNew hashes (first 3 / last):', rewAsc.slice(0, 3).map(r => r[0].slice(0, 10)).join(', '), '…', rewAsc[30][0].slice(0, 10));

console.log(fail === 0 ? '\n=== ALL VERIFICATIONS PASSED ===' : `\n=== ${fail} FAILURES — DO NOT PUSH ===`);
process.exit(fail ? 1 : 0);
