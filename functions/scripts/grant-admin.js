/**
 * Bootstrap the first admin (run once from your computer).
 *
 *   1. Create the user in Firebase console > Authentication > Add user.
 *   2. Download a service account key: Project settings > Service accounts > Generate new private key.
 *      Save it OUTSIDE the repo, e.g. C:\keys\desktop-activity.json
 *   3. In the functions folder:
 *        set GOOGLE_APPLICATION_CREDENTIALS=C:\keys\desktop-activity.json      (PowerShell: $env:GOOGLE_APPLICATION_CREDENTIALS="C:\keys\desktop-activity.json")
 *        npm run grant-admin -- you@company.com
 *
 * After that, manage everyone else from the web admin panel (Users page).
 */
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run grant-admin -- you@company.com');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: 'desktop-activity' });

(async () => {
  const user = await getAuth().getUserByEmail(email);
  await getAuth().setCustomUserClaims(user.uid, { role: 'admin', orgId: 'main' });
  await getFirestore()
    .collection('users')
    .doc(user.uid)
    .set(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || email.split('@')[0],
        role: 'admin',
        orgId: 'main',
        status: 'offline',
        disabled: false,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  console.log(`${email} is now an admin. Sign out and back in to the admin panel.`);
  process.exit(0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
