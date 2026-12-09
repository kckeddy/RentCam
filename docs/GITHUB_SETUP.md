# GitHub Repository & Secrets Hygiene

## 1. Initialize & Push Repository

```bash
git init
git add .
git commit -m "chore: RENTCAM Phase 1 foundation, migrations, mobile app, and web admin"
git branch -M main
git remote add origin <YOUR_GITHUB_REPO_URL>
git push -u origin main
```

## 2. Secrets Policy

- `.gitignore` excludes `.env*` while keeping `!.env.example`.
- Never commit `SUPABASE_SERVICE_ROLE_KEY` or mobile-money credentials.
- Configure production secrets in your hosting provider (or GitHub Actions Secrets for CI tests).
