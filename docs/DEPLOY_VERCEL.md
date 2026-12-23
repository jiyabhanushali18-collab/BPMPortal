# Deploying the website to Vercel from GitHub

Vercel's free (Hobby) plan blocks commits written by anyone but the account owner.
The workflow `.github/workflows/deploy-frontend.yml` gets around this by deploying
with the owner's Vercel token whenever the `production` branch changes.

## One-time set-up

**Owner of Vercel (Yash)**
1. In Vercel: Account Settings, Tokens, create a token. Give it a short expiry and limit it to this team.
2. On your computer, in the project folder, run `npx vercel login`, then `npx vercel link` and pick the existing project.
3. Open `.vercel/project.json`. It holds `orgId` and `projectId`. Never commit the `.vercel` folder.
4. In Vercel, Project Settings, Git: disconnect the Git repository, so Vercel stops trying to deploy blocked commits itself.

**Owner of the GitHub repo (Jiya), or Yash if made an admin**
In GitHub: Settings, Secrets and variables, Actions, New repository secret. Add:
- `VERCEL_TOKEN` (the token from step 1)
- `VERCEL_ORG_ID` (`orgId`)
- `VERCEL_PROJECT_ID` (`projectId`)

These go only in GitHub. Render and Vercel's own variables do not need them.
The website's settings (`VITE_API_BASE_URL`, `VITE_GOOGLE_CLIENT_ID`) stay in Vercel and are pulled during each deploy.

## Day to day
- Merge into `production` and the workflow deploys. Watch it under the Actions tab in GitHub.
- To redeploy without a change: Actions, Deploy website to Vercel, Run workflow.
- To stop it all: delete the token in Vercel.

## If it fails
- "Missing token / project": a secret is missing or misspelled.
- "frontend/frontend not found": the project's Root Directory setting in Vercel clashes with where the workflow runs. Tell the developer.
- Backend (Render) is deployed separately and is not touched by this.
