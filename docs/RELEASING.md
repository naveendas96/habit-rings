# Releasing

1. **Branch** from `main`; one pull request per release.
2. **Test first.** A bug gets a test that fails on the old code. A screen that hides or filters something gets a test of
   what must stay visible, at every time of day and in every layout.
3. **Version.** Raise it in `package.json`, `APP_VERSION` in `index.html` and the top of `CHANGELOG.md` (`npm test`
   fails if they differ). PATCH = fixes, MINOR = something new, MAJOR = saved data changes shape.
4. **Check locally:** `npm run lint`, `npm test`, `npm run test:e2e`.
5. **GitHub's "Tests" must be green** on the last commit. Then merge, with the owner's yes.
6. `deploy.yml` tests again, deploys, and tags the version as a GitHub release.
7. **After the deploy:** the live files match the release, then the phone checks in [DEPLOYMENT_CHECKLIST.md](DEPLOYMENT_CHECKLIST.md).
   Anything not tried on a real iPhone is reported as not tried.
8. **Something wrong?** `git revert` the merge commit in a new pull request. Saved data is in another repository and
   stays as it is.
