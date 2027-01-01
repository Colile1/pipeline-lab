# Runbook: releasing, undoing and repairing the live site

For whoever looks after the site, including the author a year from now.

## How a release happens

A push to `master` starts "Test and publish". Nothing is published unless every
test passes and the built site works in Chromium, Firefox and WebKit. The same visit
is then run on the public address.

For a version people should notice, add an entry at the top of
`frontend/releases.json`. The version at the foot of every page comes from it. Put
the reason for the change in `docs/change-log.md`.

| Change | Version |
|---|---|
| A fault fixed, or words changed | 1.0.0 to 1.0.1 |
| Something new, or results that may differ for the same file | 1.0.1 to 1.1.0 |
| Files saved by an older version no longer open | 1.1.0 to 2.0.0 |

To try a risky change first, push it to another branch and start "Test and
publish" by hand for that branch. It runs the tests and does not publish.

## Undoing a release

```bash
git revert <commit id>      # the id is at the foot of every page
git push origin master
```

This takes one normal release, a few minutes. Do not rewrite the history:
the foot of every page and the change log point to commits.

## When something fails

| What you see | What to do |
|---|---|
| "Test and publish" failed before publishing | The live site is unchanged. Read the failed step. For a visit, a picture of the page is attached to the run |
| `visit-live` failed | The new version is public and may be broken. Open the site. If it is broken, undo the release |
| "Daily visit" failed in one browser | Run it again. If it fails twice, try the steps by hand in that browser |
| "Daily visit" failed in all three | Check [githubstatus.com](https://www.githubstatus.com), then the site |
| An email says a schedule was switched off | GitHub does this after 60 days without a commit. Open Actions, choose the workflow and press "Enable workflow" |
| The build says "checksum mismatch" | A downloaded file is not the one recorded. Do not update the checksum to make it pass. Find out why it changed |
| CodeQL reports something | It is under Security, Code scanning. Fix it, or dismiss it with a reason |

## Updating the Python runtime

1. Change `VERSION` in `tools/fetch_runtime.py` and the checksums beside it.
2. Update the three entries in `tools/site_info.py` and their texts in `browser/licences`.
   A test fails until they agree.
3. Compare the three examples before and after. Scores may move slightly. If they
   do, say so in the release notes.

## If a visitor's data is ever at risk

1. Undo the release first and look for the cause second.
2. Say what happened on the "What is new" page, in plain words.
3. Add a check that would have caught it.
