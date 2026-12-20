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
 │   /revision/     Revision home + 5 sites      PATCH  /api/results  edit marks      │
 │   /teacher/      All-grades results           DELETE /api/results  delete          │
 │                                               POST   /api/login    check the code  │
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

Security: results are signed (a student can't send a fake mark). Reading, editing or deleting results needs the teacher code, which lives only in Vercel's settings, never inside the pages.

## Deploy (about 10 minutes)

### 1. Put the project on GitHub
Create a repository (private is fine) and upload **everything in this folder** (`api/`, `exam/`, `revision/`, `teacher/`, `index.html`, `favicon.svg`, `package.json`, `vercel.json`).

### 2. Create the project on Vercel
1. vercel.com → **Add New → Project** → import the repository.
2. **Framework Preset:** Other · **Root Directory:** `./` · leave Build Command and Output Directory empty.
3. Click **Deploy**.

### 3. Add the Neon database (from inside Vercel)
1. Vercel project → **Storage** → **Create Database** → **Neon** (free) → region close to you (e.g. Frankfurt) → **Connect** to the project. Vercel adds `DATABASE_URL` for you.
   *(Or create a project on neon.tech, copy the **pooled** connection string, and add it as `DATABASE_URL` in Vercel → Settings → Environment Variables.)*
2. Vercel → **Settings → Environment Variables** → add `TEACHER_CODE` = `7724`.
3. **Deployments → ⋯ → Redeploy** so the variables are used.
4. Check: open `https://YOUR-SITE.vercel.app/api/health` → `{"ok":true}`.

### 4. Your links
| Page | Link |
|---|---|
| Exam home (students) | `https://YOUR-SITE.vercel.app/` |
| Grade exams | `/exam/8/` · `/exam/9/` · `/exam/10/` · `/exam/11/` · `/exam/12/` |
| Revision home | `/revision/` |
| **Teacher: all results** | `/teacher/` (code 7724) |

### 5. Test before the exam
1. Open `/exam/9/`, join as "Test", finish and submit → **"✅ Your result was sent to Mr Ghayth."**
2. Open `/teacher/` → code `7724` → the row is there.
3. Click ✎ to change a mark, then **Download PDF**. Delete the test row with ✕.

## Marks out of 20
- Each exam has 16 points of questions: MCQ 5 · True/False 4 · Opinion 3 · Practical 4.
- The total is converted to **/20** everywhere (student result screen, teacher page, CSV, PDF): total ÷ 16 × 20. Example: 11 / 16 → 13.75 / 20.

## Teacher page (`/teacher/`)
- All grades in one table, filters by grade, class, Exam A/B and name. Refreshes by itself every 5 seconds.
- **✎ Edit marks:** change MCQ, True/False, Opinion and Practical (steps of 0.25). The new /20 total is shown before you save. Edited rows show an "edited" tag, and a student re-submitting can't overwrite your mark.
- **📄 Download PDF:** the results you are filtering (e.g. Grade 9 · 9A · Exam A), sorted by grade, class and name, with the average. Names in Arabic letters open a print window instead: choose **Save as PDF**.
- **⬇ CSV** for Excel (raw /16 and converted /20).

## Marking
- **Opinion (3 marks):** one clear sentence is enough for full marks. Very short answers (1–2 words) get 1 mark; empty gets 0.
- **Practical (4 marks):** small mistakes are accepted (capitals, spaces, typos in headers, formulas in any order, most rows right, any heading level in Word, any button in HTML…). The **"Watch how"** demo stays available in the practical question.
