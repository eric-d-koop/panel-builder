# Account setup (all free tiers)

Do these in order. Nothing here costs money, but check each vendor's current free-tier limits before relying on them: they change, and I could not verify them live. Keep every secret out of git; they go in Render's dashboard (or a local `.env`, which is git-ignored).

## 0. GitHub (needed first)
Render deploys from a Git repo.
1. Create a GitHub account if you don't have one, then a **private** repo named `panel-builder`.
2. From `panel-builder/`: `git init && git add -A && git commit -m "Initial import"`, then `git remote add origin <repo-url> && git push -u origin main`.
   (There is a `.gitignore` for `node_modules`, `out`, `.env`.)

## 1. Neon (Postgres)
1. Sign up at neon.com (GitHub login is fine). Create a project `panel-builder`, region closest to you.
2. On the project dashboard, **Connect** shows two connection strings:
   - **Pooled** (host contains `-pooler`) -> `DATABASE_URL`
   - **Direct** (no `-pooler`) -> `DATABASE_URL_DIRECT` (used only for migrations)
3. Put both in a local `.env`, then from `packages/db` run `npx drizzle-kit migrate` with `DATABASE_URL_DIRECT` set. The migration SQL is in `packages/db/migrations`.
4. Optional, for PR previews: Neon dashboard -> Branches -> create a branch per preview, or install Neon's GitHub integration.

## 2. File storage
Nothing to set up. Uploads and generated exports are stored in your Neon database (free tier is 0.5 GB; uploads are limited to 10 MB and only the newest 20 exports per project are kept). No Cloudflare account is needed.

## 3. Auth: Clerk
1. Sign up at clerk.com, create an application, enable **Organizations** (Configure -> Organizations) so block libraries can be shared per team.
2. API keys page: `CLERK_PUBLISHABLE_KEY` (starts `pk_`) and `CLERK_SECRET_KEY` (starts `sk_`).
3. Add your Render URL (step 4) under allowed origins/redirects once you have it.

## 4. Render (hosting)
1. Sign up at render.com with GitHub and authorise the repo.
2. **New -> Blueprint**, pick the repo. Render reads `render.yaml` and creates `panel-builder-web` on the **free** plan.
3. When prompted for the `sync: false` variables, paste the values from steps 1 and 3. They can be changed later under the service's **Environment** tab.
4. Wait for the first deploy, open the `onrender.com` URL. Free services sleep after ~15 min idle, so the first load after a pause takes ~30 s.
5. PR previews: Render dashboard -> the service -> Settings -> Previews (the Blueprint already sets `previews.generation: automatic`). Previews of paid-plan services can bill; confirm previews stay on the free plan before enabling them.

## 5. Checklist of values
| Variable | From |
|---|---|
| `DATABASE_URL` | Neon pooled string |
| `DATABASE_URL_DIRECT` | Neon direct string |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk |

Send me none of the secrets. When these exist, the only thing I need is for you to tell me they're set; the app reads them from the environment.
