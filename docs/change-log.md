# Change log

What changed after the degree submission, why, and how. Newest first. Each
entry is written with the change itself. "Asked for" means the author
requested it; "found" means it came up while testing something else.

To see the exact code for an entry, use the commit id with `git show`. Entries
without an id are in the commit that added them (`git log -S"entry title"`).

## 31 December 2026: launch as a public site

The starting point is the tag `submission-2026`, the version handed in.

### `a836a33` README rewritten as a case study
- **Why:** asked for a portfolio piece. The old README explained how to run a
  local tool, and a recruiter has a few minutes.
- **How:** the problem, the findings, the design and the trade-offs come first.
  The old text moved to `docs/local-app.md`, so nothing was lost.

### `a48f20a` Recover from an interrupted download
- **Why:** found. The connection dropped during the first test of the live
  site, and the page showed an unfinished sentence from a library.
- **How:** missing files are fetched once more. If that fails, the page says
  the download was interrupted and that running the test again will continue it.
- **Checked by:** blocking one file on purpose, then unblocking it.

### `179e738` Warn when the recommended model stops early
- **Why:** found. The downloaded script for the heart example printed a
  warning that the page had not mentioned.
- **How:** the engine already recorded this. The page now says it beside the
  recommendation and names a scaling that lets the model finish.

### `b714fc2` Image shown when the link is shared
- **Why:** the pages pointed to an image that did not exist.

### `22db86a` The registered prediction opens on the Findings page
- **Why:** found. That experiment compares two options, and the overall test
  needs three, so the page crashed. The study's most important honest result
  could not be opened.
- **How:** with two options the single comparison is the whole analysis. It is
  one-sided, because the registration fixed it that way.
- **Checked by:** the numbers equal `docs/analysis/heldout_test.py`. A new test
  opens every recorded experiment.

### `7e5b06d` Tests and publishing on every push
- **Why:** a mistake should not be able to reach the public site.

### `bc42af2` The public site
- **Why:** asked for a free, live version. A free server would sleep, and
  visitors would have to upload their data.
- **How:** the app's own pages are exported as files, and the research engine
  runs inside the visitor's browser.

### `1cebf3c` An advisor for one dataset
- **Why:** the project could show its own results but could not help anyone
  with theirs.
- **How:** one choice is changed at a time on the same folds, a plain rule
  decides what to keep, and rows set aside at the start give the final score.

### `e758acd` Summary page corrected
- **Why:** found. Several numbers were older than the final report.
- **How:** each was replaced with the figure in the report.

### `613039b` Find the engine beside the repository
- **Why:** found. The engine's folder was fixed to one computer, so a fresh
  copy could not start. Findings also re-read the record for every test.
- **How:** the folder is looked up, or set with `PIPELINE_LAB_ENGINE`.
