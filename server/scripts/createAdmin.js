/**
 * Securely provision a clinic administrator.
 *
 * Usage (from the repo root, with the service account configured in .env):
 *   node server/scripts/createAdmin.js "Admin Name" admin@example.com "StrongPassword123!"
 *
 * What it does:
 *  1. Creates or fetches the Firebase Auth user.
 *  2. Sets a custom claim `admin: true` — the ONLY source of admin privilege.
 *     Client-side code can never write custom claims, so privilege escalation
 *     through the frontend is impossible.
 *  3. Writes the users/{uid} document with role: "admin".
 */
const path = require('path');
process.env.FIREBASE_SERVICE_ACCOUNT_PATH =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.join(__dirname, '..', '..', 'serviceAccountKey.json');

const { initAdmin, admin } = require('../firebaseAdmin');

async function main() {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password) {
    console.error('Usage: node server/scripts/createAdmin.js "<name>" "<email>" "<password>"');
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
    user = await admin.auth().getUserByEmail(email);
    console.log('Existing auth user found:', user.uid);
  } catch {
    user = await admin.auth().createUser({ email, password, displayName: name });
    console.log('Created auth user:', user.uid);
  }

  await admin.auth().setCustomUserClaims(user.uid, { admin: true });
  console.log('Custom claim set: admin=true');

  await admin.firestore().doc(`users/${user.uid}`).set(
    { name, email, role: 'admin', createdAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );
  console.log(`Done. ${name} (${email}) is now a clinic administrator.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
