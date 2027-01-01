# Pipeline Lab

[![Test and publish](https://github.com/Colile1/pipeline-lab/actions/workflows/site.yml/badge.svg)](https://github.com/Colile1/pipeline-lab/actions/workflows/site.yml)

**Which data preparation steps actually help your model?** Drop in a CSV or
Excel file and Pipeline Lab checks it for problems, tests the steps on your
data and tells you which are worth keeping. It shows where the model goes wrong
and which columns it relies on. You get the scikit-learn code, a report with a
draft of your methods section, and predictions for new rows. It runs inside your
browser, so the file never leaves your computer.

**[Open the live site](https://colile1.github.io/pipeline-lab/)**. There is
nothing to install and no account. To see it work without a file of your own,
[start with an example](https://colile1.github.io/pipeline-lab/check.html).

![The result for the heart disease example: a recommendation, the scores behind it and the generated code](docs/figures/site-result.png)

## The problem

Scaling, filling gaps, encoding categories and dropping columns are usually
settled by habit. "Always scale your data" is good advice for a support vector
machine and does nothing for a random forest.

This began as an honours research project at North-West University, which
measured those choices across 36 public datasets and 13 899 recorded runs. The
site puts both halves in one place: what happened on public data, and a way to
find out what happens on yours.

## What the research found

- Most choices made no detectable difference. The ones that did belonged to
  particular models.
- Standard scaling helped the support vector machine on 12 of 16 datasets
  (Holm-adjusted p = 0.0071). Tree ensembles barely noticed scaling.
- With a different random seed, only 35 percent of the missing-value findings
  came back.
- One prediction was [registered in advance](docs/PREREGISTRATION-HELDOUT.md)
  and tested on five unseen datasets. It won on three and was **not confirmed**.
  The site says so.

## Who it is for

**Thandi** has a CSV from her department, a deadline and data she may not
upload anywhere. She needs an answer about her own file, and code she can run.

**Pieter** is hiring and has three minutes. He needs something that opens at
once, an example to click and a reason to believe it.

Every feature on the public site serves a step in
[their journeys](docs/user-journeys.md). The two are design assumptions, and
have not yet been tested with real users.

## How it works

```mermaid
flowchart LR
  subgraph build [Built once by GitHub Actions]
    record[(Run record<br/>SQLite)] --> export[Export to JSON]
    engine[Research engine<br/>Python] --> pack[Pack as a zip]
  end
  subgraph visitor [In the visitor's browser]
    pages[Pages] --> worker[Web worker<br/>Pyodide + scikit-learn]
    csv[Your file] --> check[Data check]
    check --> worker
    worker --> answer[Recommendation, code,<br/>report, predictions]
  end
  export --> pages
  pack --> worker
```

The research engine is ordinary Python, in
[its own repository](https://github.com/Colile1/pipeline-lab-engine).
[Pyodide](https://pyodide.org) runs that same code in a web worker, so the site
and the study score a pipeline in exactly the same way. The pages are plain
HTML, CSS and JavaScript, with no framework and nothing loaded from other sites.

A test on your data goes like this:

1. A fifth of the rows is set aside before anything is tried.
2. Each model is scored with plain preparation, using five-fold cross-validation.
3. One thing is changed at a time, on the same folds.
4. A change is kept only if it wins in at least four of the five folds and by
   more than the fold-to-fold noise.
5. The winner is scored once on the rows set aside in step 1.

## Decisions and trade-offs

**Python in the browser, not on a server.** Free servers sleep, and a visitor
would wait for one to wake. They would also have to upload their data. Running
in the browser removes both problems and costs nothing to host. The price is a
download of about 40 MB before the first test, a cap of 2 000 rows, and speed
that depends on the visitor's computer.

**A rule for keeping changes, not a p-value.** The folds of a single dataset
overlap, so the usual tests would claim more certainty than there is. The tool
uses a plain rule and describes it as one. Significance tests are kept for the
research pages, where each dataset is an independent observation.

**Rows set aside before the search.** Trying a dozen options and quoting the
best score flatters the result. The winner is therefore scored once more on
rows that had no part in choosing it, and the site shows that score separately.

**Date order as a choice, not a default.** Mixed rows flatter a model that has to
predict the future. On a made-up climbing price, one model's error was 1.6 with
rows mixed and 54.5 in date order. But many files have dates that do not matter
to the question, so the site explains the difference and lets the visitor choose.

**Patients on one side of the split.** With several rows for one person, a model
can recognise the person instead of learning what will hold for the next one.
The site spots likely ID columns and offers to keep their rows together. It does
not decide alone, because mixed rows are the right test for a model that will
meet the same people again.

**A floor worth beating.** The first public version compared each model with
always giving the same answer. On the score used here, random guessing does much
better than that, so models that had learned nothing were recommended. Now a
model must beat the better way of guessing clearly in the rounds, and again on
rows set aside. My first fix looked fine with one simple classifier, but the real
tool tries several models, and recommended a useless one 18 to 21 percent of the
time. The rule in use was chosen on half of about 4 900 made-up datasets and
checked on the other half, where it was fooled 2 to 7 percent of the time
([the measurement](browser/tests/guess_rule_choose.py)). It has since been measured
on three classes, numbers, grouped rows and date order as well, and was fooled at
most 6 percent of the time. The price falls on small files: with 100 rows, more than
half of real but moderate patterns between classes are reported as "could be luck" or no better
than guessing. For numbers the rule turned out stricter than it had to be, so it was
loosened after a second check on new data, where it now finds about 70 percent
of such patterns in place of 14.

**A file, not an account.** Logging in would let people see their results on any
device. It would also mean storing email addresses and column names for people who
chose this site because nothing leaves their computer. Kept results can be saved
to a file and opened elsewhere instead.

**Mean filling as the baseline, not deleting rows.** Deleting incomplete rows
looked strong in an early analysis. It was being scored on a smaller, easier
set of rows. The finding was withdrawn, and the tool avoids the same trap.

**Pages exported from the app, not rewritten.** The public site is generated
from the full app's own templates and functions. Two versions of a number
cannot drift apart when there is only one.

**A small Excel reader instead of a library.** The page loads no
third-party scripts, so there is less to trust and to keep up to date. Reading
cells, dates and sheet names takes one short file, tested on a workbook saved by
Excel. It does not read old `.xls` files,
and says so.

**Trust that can be checked.** A company asks about privacy, browsers, accessibility
and upkeep before it asks about features. Each has an answer here with something
behind it: a [privacy page](https://colile1.github.io/pipeline-lab/privacy.html) that
shows how to check its own claim, a release that waits for Chromium, Firefox and
Safari's engine, an accessibility check on every page, a licence list read from the
packages themselves, and a [runbook](docs/runbook.md). What is missing is stated too:
nobody has certified it, and it has not been tried with a screen reader.

## What I would build next

- Watch five people use it, then fix what stops them.
- Combine date order with rows that belong together, for repeated visits over time.
- Add more recorded datasets with categories, where the evidence is thinnest.

## Run it yourself

Running your own copy needs permission (see [Copyright](#copyright)). You need Python 3.11, Node 24 and both repositories side by side.

```bash
git clone https://github.com/Colile1/pipeline-lab
git clone https://github.com/Colile1/pipeline-lab-engine
cd pipeline-lab
pip install -r requirements.txt
python tools/build_site.py --serve    # http://127.0.0.1:8010
```

The full app, which can also launch new experiments, is described in
[docs/local-app.md](docs/local-app.md). To run the site inside an organisation, see
[docs/self-hosting.md](docs/self-hosting.md).

## Tests

```bash
pip install -r ../pipeline-lab-engine/requirements.txt
python -m pytest browser/tests/test_advisor.py    # the recommendation logic
node --test browser/tests/*.test.mjs              # file reading, data check, report
python -m pytest browser/tests/test_site.py       # the built site
node browser/tests/site_smoke.mjs build/site      # every example, end to end
node browser/tests/visit.mjs build/site firefox   # a visit in a real browser
cd backend && python -m pytest                    # the app
```

GitHub Actions runs these on every push, and publishes only if they all pass. The
live site is visited again once a day.
App tests that open the two private repositories run on the author's machine.

## Why things changed

[The change log](docs/change-log.md) gives the reason for every change since the
degree submission, how it was made and how it was checked.

## Security and problems

Report faults through the [problem form](https://github.com/Colile1/pipeline-lab/issues/new?template=problem.yml).
For anything that could expose a visitor's data, read [SECURITY.md](SECURITY.md) first.

## Copyright

Copyright 2026-2027 Colile Sibanda. All rights reserved. The site is free to use,
and what it makes for you is yours. Copying the code or running your own copy needs
written permission. See [LICENSE](LICENSE).

## About

Built by Colile Sibanda, BSc Honours, North-West University, 2026. The version
submitted for the degree is tagged
[`submission-2026`](https://github.com/Colile1/pipeline-lab/tree/submission-2026).
