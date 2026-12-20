# Mr Ghayth Khezami's ICT Exam Platform

**Free setup that works 24/7: Vercel + Neon only (no Render, no QR codes).**

## Architecture

```
 Students (any PC / phone, no sign-in)            Teacher (code 7724)
        │  open the site, take the exam                 │  /teacher/  (all grades, edit marks, PDF)
        ▼                                               ▼
 ┌──────────────────────────── Vercel (free Hobby plan) ────────────────────────────┐
 │  Static pages (CDN, always on)                Serverless API (always on)           │
 │   /              Exam home                    POST   /api/results  save a result   │
 │   /exam/8…12     Exam-only sites              GET    /api/results  list (teacher)  │
 │                                               PATCH  /api/results  edit marks      │
 │   /teacher/      All-grades results (app)     DELETE /api/results  delete          │
 │                                               POST   /api/login    check the code  │
 │                                               GET/POST /api/push   notifications   │
 └──────────────────────────────────────────────────────┬─────────────────────────────┘
                                                        │ SQL (TLS)
                                                        ▼
                                  ┌──── Neon Postgres (free plan) ────┐
                                  │  table "results" (created by itself)│
                                  └─────────────────────────────────────┘
```

Why this is "24/7" for free:
- **Vercel** serves the pages from its CDN and runs the API as serverless functions. They never sleep (the first request after a quiet period takes about one second longer).
- **Neon** pauses the database when nobody uses it and wakes it by itself on the next request in under a second. No result is ever lost.

On submit, the student's page sends the signed result to `/api/results`, which saves it in Neon. The teacher page refreshes every 5 seconds. If the internet drops, the result is kept on that computer and sent automatically when the connection comes back.

Reading, editing or deleting results needs the teacher code. Configure a strong `TEACHER_CODE` in Vercel; do not use the example default. The exam timer, answers, and scoring run in the student's browser, so they are not a tamper-proof exam system.

## Official exam

Each grade has one fixed paper and a 30-minute timer. Students can review their current answers with **View my exam paper**, return to any question, and submit **after 20 minutes** (during the final 10 minutes). The exam submits automatically when time runs out. The paper review is an on-screen preview, not a downloadable PDF.

There is **only one exam for each grade: the official exam** (no Exam A / Exam B, no revision site). Old `/revision/` links go to the exam home. On the teacher page, results saved before this update are hidden (a **Show** link lists them).

## Teacher app on your phone + instant notifications

`/teacher/` is an installable app (PWA). Sign in once with the teacher code: you stay signed in on that device until you press **Lock** (or change `TEACHER_CODE` in Vercel, which signs out every device and stops their notifications).

Each time a student submits the **official exam**, every device that turned notifications on gets one, even when the app is closed, for example:
> 🏆 Ali Ahmed got 20/20 · From Grade 9 · 9A · at 10:42 · MCQ 5/5 · T/F 4/4 · Opinion 3/3 · Practical 4/4

A retry of the same result never sends a second notification.

- **Android (Chrome):** open `https://YOUR-SITE.vercel.app/teacher/` → **Install** (or ⋮ → *Add to Home screen*) → open the app → sign in → **Turn on** notifications.
- **iPhone (iOS 16.4+):** open the link in Safari → Share → **Add to Home Screen** → open *ICT Results* from the Home Screen → sign in → **Turn on**. (On iPhone, notifications only work in the installed app.)
- Tap 🔔 in the app to send yourself a **test** notification or turn them off.

## Deploy (about 10 minutes)

### 1. Put the project on GitHub
Create a repository (private is fine) and upload **everything in this folder** (`api/`, `exam/`, `teacher/`, `index.html`, `favicon.svg`, `package.json`, `vercel.json`).

### 2. Create the project on Vercel
1. vercel.com → **Add New → Project** → import the repository.
2. **Framework Preset:** Other · **Root Directory:** `./` · leave Build Command and Output Directory empty.
3. Click **Deploy**.

### 3. Add the Neon database (from inside Vercel)
1. Install Neon from the Vercel Marketplace, create a database, and connect it to the project. Vercel adds `DATABASE_URL` for you.
   *(Or create a project on neon.tech, copy the **pooled** connection string, and add it as `DATABASE_URL` in Vercel → Settings → Environment Variables.)*
2. Vercel → **Settings → Environment Variables** → add `TEACHER_CODE` with a strong private value.
   For notifications also add `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` (`mailto:your-email`). Make a key pair with `npx web-push generate-vapid-keys`; keep the private key only in Vercel.
3. **Deployments → ⋯ → Redeploy** so the variables are used.
4. Check: open `https://YOUR-SITE.vercel.app/api/health` → `{"ok":true}`.

### 4. Your links
| Page | Link |
|---|---|
| Exam home (students) | `https://YOUR-SITE.vercel.app/` |
| Grade exams | `/exam/8/` · `/exam/9/` · `/exam/10/` · `/exam/11/` · `/exam/12/` |
| **Teacher: all results** | `/teacher/` (your configured teacher code) |

### 5. Test before the exam
1. Open `/exam/9/`, join as "Test", finish and submit → **"✅ Your result was sent to Mr Ghayth."**
2. Open `/teacher/` → enter your configured teacher code → the row is there.
3. Click ✎ to change a mark, then **Download PDF**. Delete the test row with ✕.

## Marks out of 20
- Each exam has 16 points of questions: MCQ 5 · True/False 4 · Opinion 3 · Practical 4.
- The total is converted to **/20** everywhere (student result screen, teacher page, CSV, PDF): total ÷ 16 × 20. Example: 11 / 16 → 13.75 / 20.

## Teacher page (`/teacher/`)
- All grades in one table, filtered by grade, class and name. Refreshes by itself every 5 seconds.
- **See all grades →** in a grade's teacher panel (on its exam page) opens this table straight away, without typing the code again. That sign-in lasts for the browser tab only, so a student's computer never stays signed in. **Lock panel** signs out of both.
- **✎ Edit marks:** change MCQ, True/False, Opinion and Practical (steps of 0.25). The new /20 total is shown before you save. Edited rows show an "edited" tag, and a student re-submitting can't overwrite your mark.
- **📄 Download PDF:** the results you are filtering (e.g. Grade 9 · 9A), sorted by grade, class and name, with the average. Names in Arabic letters open a print window instead: choose **Save as PDF**.
- **⬇ CSV** for Excel (raw /16 and converted /20).

## Marking
- **Opinion (3 marks):** one clear sentence is enough for full marks. Very short answers (1–2 words) get 1 mark; empty gets 0.
- **Practical (4 marks):** small mistakes are accepted (capitals, spaces, typos in headers, formulas in any order, most rows right, any heading level in Word, any button in HTML…). Each practical question has a **▶ Watch how to solve a task like this** animated demo (it shows the steps on different example data) and a step-by-step hint tailored to its task, with placeholders for the student's values.
