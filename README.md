# Ежедневник — Next.js + Firebase

Same planner as the artifact version, rebuilt as a real Next.js app backed by
Firebase (Google sign-in + Firestore), ready to deploy to Vercel.

## 1. Create the Firebase project

1. Go to https://console.firebase.google.com and click **Add project**.
   Give it any name (e.g. `moy-ezhednevnik`) and finish the wizard (you can
   skip Google Analytics).
2. In the left sidebar, open **Build → Authentication → Get started**, then
   enable the **Google** sign-in provider (toggle it on, pick a support
   email, save).
3. In the left sidebar, open **Build → Firestore Database → Create
   database**. Choose **production mode** and pick a region close to you.
4. Once created, go to the **Rules** tab of Firestore and paste in the
   contents of `firestore.rules` from this project, then click **Publish**.
   This restricts every user to only reading/writing their own data.
5. Back in **Project settings** (gear icon, top left) → **General** → scroll
   to **Your apps** → click the **</> (web)** icon to register a new web
   app. Give it a nickname, you don't need Firebase Hosting here. Firebase
   will show you a `firebaseConfig` object with your keys.

## 2. Where the keys go

Copy `.env.local.example` to `.env.local` in the project root, and fill in
each value from the `firebaseConfig` object Firebase just showed you:

```
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
```

`.env.local` is already in `.gitignore`, so it never gets committed. These
are the same keys you'll later paste into Vercel's dashboard for the live
deployment (see step 4) — they're safe to expose in the browser bundle since
`firestore.rules` is what actually enforces access, not secrecy of these
values.

## 3. Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000, sign in with Google, and it should start
saving to Firestore (check the Firestore **Data** tab in the console to see
documents appear under `users/<your-uid>/...`).

## 4. Deploy to Vercel

1. Push this project to a GitHub repo (`git init && git add . && git commit
   -m "init" `, create a repo on GitHub, `git push`).
2. Go to https://vercel.com, click **Add New → Project**, and import that
   repo. Vercel auto-detects Next.js — no build settings to change.
3. Before deploying, open **Environment Variables** in the import screen
   (or later under **Project → Settings → Environment Variables**) and add
   the same six `NEXT_PUBLIC_FIREBASE_*` keys from your `.env.local`.
4. Click **Deploy**. You'll get a `https://your-app.vercel.app` URL that
   works on both desktop and phone.
5. One more Firebase step: open **Authentication → Settings → Authorized
   domains** in the Firebase console and add your new
   `your-app.vercel.app` domain (and any custom domain you attach later),
   otherwise Google sign-in will block requests from it.

## Data model (Firestore)

```
users/{uid}/days/{YYYY-MM-DD}   -> { three, plus, grat }
users/{uid}/months/{YYYY-MM}    -> { items, income }
users/{uid}/transactions/{id}   -> { date, sign, amount, note, createdAt }
```

## Free tier notes

Everything here — Firestore reads/writes, Firebase Auth with Google, and
Vercel's Hobby hosting — comfortably fits inside free limits for a
single-user personal app. See the chat for the specific numbers.
