const { execSync } = require('child_process');
const fs = require('fs');
const GIT = '"C:\\Program Files\\Git\\cmd\\git.exe"';
const fmt = '"%H|%T|%P|%ad|%cd|%an <%ae>|%cn <%ce>|%s"';
const out = execSync(`${GIT} log --format=${fmt} --date=iso`, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
fs.mkdirSync('C:/Users/user/.secrets/carelingo-backup-meta', { recursive: true });
fs.writeFileSync('C:/Users/user/.secrets/carelingo-backup-meta/original-history.txt', out);
console.log('recorded lines:', out.trim().split('\n').length);
