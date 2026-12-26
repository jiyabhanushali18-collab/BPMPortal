# Deploying the website to Vercel

The website is the Vercel project behind `https://bpm-portal-gamma.vercel.app`. That project is connected to the GitHub repository `yashcanbuild/BPMPortal`.

## How it deploys

- Vercel's own GitHub connection builds and publishes the site **every time the `production` branch changes**.
- There is no GitHub Actions workflow for it any more (26 Dec 2026). The old `deploy-frontend.yml` deployed to an earlier Vercel project that no longer exists, so it was removed.
- **Settings it needs** (Vercel → Project → Settings → Environment Variables, type "Config"):
  - `VITE_GOOGLE_CLIENT_ID`
  - `VITE_API_BASE_URL`: the backend, `https://bpmportal-8kjb.onrender.com`
- **The site's security rule** in `frontend/vercel.json` (`connect-src`) must list the backend's address. A new backend address must be added there, or the browser blocks every request.
- **Google sign-in:** the site's address must be listed under Authorized JavaScript origins in Google Cloud Console.

## If deployments from teammates' commits are ever blocked

Vercel's free (Hobby) plan can refuse to deploy commits written by anyone other than the account owner. While the repository is public this does not apply. If it ever happens, there are two options:
- bring back a GitHub Actions workflow that deploys with the owner's Vercel token, using a fresh token and this project's IDs;
- or move the project to a paid Vercel team.
