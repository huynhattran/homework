# GitHub Pages deployment — EduQuiz Pro

## What this deployment does

- Publishes only the repository-root `index.html` as the static website.
- Does not publish the old `public/index.html`, Firebase test page, Netlify Functions, service-account files, or repository configuration files.
- Uses GitHub Actions to build and deploy the static frontend to GitHub Pages.

Expected address: https://huynhattran.github.io/homework/

## Enable GitHub Pages

After merging the deployment workflow into `main`:

1. Open **Settings → Pages** in this repository.
2. Under **Build and deployment**, choose **GitHub Actions** as the source.
3. Open **Actions** and run **Deploy EduQuiz Pro to GitHub Pages**, or push a later commit to `main`.
4. Wait for the workflow to finish successfully.

## Important: static frontend is not the complete production app

GitHub Pages only hosts static files. It does not execute Netlify Functions or other server-side code.

The current repository README describes the Firebase migration as incomplete. The frontend includes Firebase Authentication and Firestore client calls, but the data model, role permissions, account provisioning, answer-key privacy, and server-side grading still need to be completed and tested. The current deny-by-default Firestore rules must not be replaced with public read/write rules.

Before using real student or teacher accounts:

- Finish and deploy the backend on Firebase Cloud Functions (or another server-side host).
- Move privileged account creation and grading to trusted server-side functions.
- Keep answer keys inaccessible to student clients.
- Review Firestore and Storage rules against every operation and role.
- Add `huynhattran.github.io` to Firebase Authentication authorized domains.
- Test with separate admin, teacher, and student accounts.

Do not commit Firebase service-account JSON, private keys, or other server secrets. Firebase web configuration in a browser app is not a substitute for Firestore Security Rules.

## Rollback

The workflow is isolated in its own branch and should be merged only after review. The existing `main` application files and Firebase data are not changed by this deployment setup.
