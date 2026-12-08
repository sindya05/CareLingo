/**
 * Securely provision a clinic administrator.
 *
 * Usage (from the repo root, with the service account configured in .env):
 *   Interactive (password hidden as you type):  npm run create:admin
 *   One-shot:  node server/scripts/createAdmin.js "Admin Name" admin@example.com "StrongPassword123!"
 *
 * What it does:
 *  1. Creates or fetches the Firebase Auth user.
 *  2. Sets a custom claim `admin: true` — the ONLY source of admin privilege.
 *     Client-side code can never write custom claims, so privilege escalation
 *     through the frontend is impossible.
 *  3. Writes the users/{uid} document with role: "admin".
 */
const path = require('path');
const readline = require('readline');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
if (!process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH = path.join(__dirname, '..', '..', 'serviceAccountKey.json');
}

const { initAdmin, getFirestore } = require('../firebaseAdmin');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue } = require('firebase-admin/firestore');

/** Read a line from stdin. When `hidden`, characters are masked (not echoed). */
function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
    if (hidden) {
      // Suppress echo while typing the password
      rl.stdoutMuted = true;
      rl._writeToOutput = function _writeToOutput(stringToWrite) {
        if (rl.stdoutMuted) {
          // Echo a single asterisk per character typed, none for newlines
          if (stringToWrite !== '\r' && stringToWrite !== '\n' && !stringToWrite.includes('\n')) {
            rl.output.write('*');
          }
        } else {
          rl.output.write(stringToWrite);
        }
      };
    }
  });
}

async function main() {
  let [name, email, password] = process.argv.slice(2);

  if (!name || !email || !password) {
    console.log('CareLingo administrator provisioning');
    name = name || (await ask('Admin display name: '));
    email = email || (await ask('Admin email: '));
    password = password || (await ask('Admin password (hidden): ', { hidden: true }));
    console.log('');
  }
  if (!name.trim() || !email.includes('@') || !password) {
    console.error('Name, a valid email and a password are required.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Choose a password of at least 8 characters.');
    process.exit(1);
  }

  if (!initAdmin()) {
    console.error(
      'Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT_PATH in .env\n' +
        'to a service account JSON file stored OUTSIDE this repository.'
    );
    process.exit(1);
  }

  let user;
  try {
    user = await getAuth().getUserByEmail(email);
    console.log('Existing auth user found:', user.uid);
  } catch {
    user = await getAuth().createUser({ email, password, displayName: name });
    console.log('Created auth user:', user.uid);
  }

  await getAuth().setCustomUserClaims(user.uid, { admin: true });
  console.log('Custom claim set: admin=true');

  await getFirestore().doc(`users/${user.uid}`).set(
    { name, email, role: 'admin', createdAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  console.log(`Done. ${name} (${email}) is now a clinic administrator.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
