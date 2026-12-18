# Cardimize production release and rollback

## Switch production to the quality-gated workflow

1. Open a pull request for the workflows and review the changes and hosted quality results, including iPhone SE WebKit and Pixel 7 Chromium. Preview the six packaged files together. Pause merges into `main` during the switch and choose a window outside the scheduled offer run at 14:15 UTC.
2. Match the live HTML and catalog to the last successful Pages run. Record its SHA and run URL, smoke-test it, and retain its six site files as the pre-cutover baseline. Record the current Pages source and path. Check that no branch-based Pages job or legacy offer-update run is active before the switch.
3. In Settings → Pages, select **GitHub Actions** as the source before merging the pull request. Keep the `github-pages` environment restricted to `main` where supported. Protect `main` with pull requests and all three hosted quality checks where supported. Verify that neither scheduled monitoring nor another workflow can publish around the gate.
4. Merge the approved pull request and follow **Publish Cardimize** for the resulting SHA. If the source change started a legacy Pages job, verify it completed before the first gated deployment. If a required quality job fails, fix it through a new pull request and verify the live site still serves the pre-switch release.
5. Confirm live `release.json` matches the successful run SHA. Compare the returned catalog and HTML to that commit, then smoke-test Home, Go Big and offer details on the existing public URL. Record the SHA, run URL and smoke-test outcome as the first last-known-good release under the new workflow. A release is eligible as a rollback target only after those checks.

Confirm the first gated candidate passes all required checks before the switch.
If the first deployment is blocked, verify that the recorded baseline is still
serving. After a successful deployment, use the rollback procedure below. Until
a gated release has passed its live smoke test, the recorded pre-cutover
baseline is the fallback for a rollback pull request.

## Review monitoring evidence

The daily run keeps issuer link and offer reports in the
`offer-monitoring-reports` artifact. A failed run can still have diagnostics.
A successful run with catalog changes can also offer a separate
`offer-catalog-review-candidate` artifact containing a patch and its base SHA.

Check that the workflow succeeded, the patch base matches the current
`main` tip, and both reports are less than 24 hours old. If any condition
fails, rerun monitoring on current `main` for new evidence. Review every
changed record, including reconfirmations, against the issuer's official
product page. Reconfirm the material terms when approving the pull request
and regenerate stale candidates. Open the pull request with `cards.json`
only and link the run with the evidence. Require all three quality jobs
before merging. The production workflow repeats the checks on the exact
merged commit.

## Restore the last-known-good release

1. Pause routine merges, then identify the last revision supported by a
   successful **Publish Cardimize** run and a recorded live smoke test, or
   use the recorded pre-cutover baseline during the first rollout.
   Save the incident run, rollback SHA and previous live SHA.
2. From current `main`, create a rollback branch. Restore the production
   files from the known-good revision, keeping the current workflow and
   quality checks. If the broken change altered a workflow, repair that
   workflow in the rollback pull request as well.

   ```bash
   git fetch origin main
   git switch --create rollback/cardimize origin/main
   git restore --source="$LAST_GOOD_SHA" -- \
     index.html cards.json manifest.webmanifest motion.css redesign.css sw.js
   git diff -- index.html cards.json manifest.webmanifest motion.css redesign.css sw.js
   ```

3. Open the rollback pull request and require catalog validation, regressions,
   WebKit and Chromium. If a restored release is incompatible with current
   checks, fix the compatibility problem in the pull request and rerun the
   checks. Merge after review. Production deploys the newly tested rollback
   commit through the same gate.
4. Confirm live `release.json` names the rollback commit. Compare the live
   assets to the intended restore, smoke-test the public URL, and record the
   rollback SHA and run. Resume merges when production is healthy.

The full-catalog freshness audit remains advisory because legacy offer
records already require separate review. Freshness and completeness of the
reports used to build a new offer candidate are required.
