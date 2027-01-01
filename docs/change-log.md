# Change log

What changed after the degree submission, why, and how. Newest first. Each
entry is written with the change itself. "Asked for" means the author
requested it; "found" means it came up while testing something else.

To see the exact code for an entry, use the commit id with `git show`. Entries
without an id are in the commit that added them (`git log -S"entry title"`).

## 1 January 2027: from prototype to product

The author asked for a site a company could rely on. The gap was not features. It
was the questions a careful organisation asks first: who made this, is the data
safe, does it work in our browser, and can the answer be believed?

### All rights reserved
- **Why:** the site said "no licence yet", which left people guessing. The author owns the
  work and chose to reserve all rights.
- **How:** a `LICENSE` file, and the same message on the About and Licences pages and in the
  README. The site stays free to use, also at work, and the reports, scripts and predictions
  it makes belong to the visitor to use. Running a private copy needs permission, so no
  package for companies will be offered.

### The first security scan
- **Found:** two reports, and neither could affect a visitor. A query in the local app
  used column names from a request, after checking them against a fixed list. A test
  looked for script tags in small letters only.
- **How:** the app now uses its own copy of the name, so nothing from a request
  reaches the query. The test ignores capitals.
- **Checked by:** 49 app tests and the 10 report tests. The next scan cleared the second
  report and still lists the first. That one is a false alarm: only names from the
  fixed list can reach the query, and the public site has no database to query.

### Real patterns in numbers are no longer called luck so often
- **Why:** the site told people with small files that a useful model might be luck. With
  100 rows it recognised 14 to 18 percent of real patterns in ordinary numbers.
- **How:** for a number, the model must beat the average in four of five rounds, by more than one
  standard error, and again on rows set aside. The extra margin stays for classes.
  It is needed there because random guessing scores well on macro-F1, while nothing useless
  easily beats the average.
- **Confirmed on 6 341 new datasets**, half of them skewed like prices. Useless models were
  recommended at most 4.3 percent of the time, against a limit of 10. Real patterns
  in 100 rows were found 69 to 73 percent of the time, and in skewed data 35 to 41 percent, up from 3.
- **Not changed:** numbers in date order or in groups keep the strict rule, because that
  combination was not measured.

### A runbook, and notes for running it on a private network
- **Why:** the steps for undoing a release were in the author's head, and an organisation
  that blocks public sites had no instructions.
- **How:** `docs/runbook.md` covers releases, version numbers, undoing one, and what each alarm
  means. `docs/self-hosting.md` says what a web server needs and how to check a copy.
- **Changed from the plan:** no ready-made package is offered. Without a licence nobody else
  may run a copy, so that decision comes first. The release visit already shows that the
  site works from another address and contacts no other.

### Firefox and Safari's engine, and a daily visit
- **Why:** a company does not choose its browser to suit this site, and until now only Chromium
  was tested. Nothing watched the site between releases either.
- **How:** the whole visit now runs in Chromium, Firefox and WebKit before a release, and a
  release waits for all three. The same visit runs on the live site once a day, and
  GitHub emails the owner if it fails. WebKit on Linux is close to Safari on a Mac or iPhone, but it
  is not the same program.
- **Also:** the tools that build the site are pinned to exact commits, so a tool that
  is taken over cannot change a release unnoticed. Updates are proposed monthly. CodeQL reads the
  code for security faults every week and on every release.
- **Found by it at once:** opening the column summary before choosing a file raised an
  error in all three browsers. The release was stopped and the fault fixed. The author's own
  test browser had been hiding such errors.

### A page that breaks says so
- **Why:** when a script failed, a button simply did nothing.
- **How:** a message gives the browser's reason, says that the file was not changed or sent
  anywhere, and links to the problem form. The reason is not sent along. Without JavaScript the page
  says what is needed.
- **Checked by:** the release visit breaks a page on purpose and looks for the message.

### The guess rule holds on all four other kinds of data
- **Result:** 6 685 made-up datasets were tested, and 165 more were refused with a reason.
  The live rule recommended a useless model at most 6.1 percent of the time, within the
  10 percent limit. The worst cases were three classes and grouped rows.
- **The price:** with rows in date order it found a real but moderate pattern in none of
  the 100-row files, and in 10 to 14 percent of the 300-row ones. With grouped rows it
  was 3 to 6, and 28 to 39 percent. Both kinds are hard on purpose, and the rule
  stays strict there.
- **Too strict for numbers:** it was almost never fooled (0.4 percent at most) and
  found only 13 to 14 percent of real patterns in 100-row files. A looser rule, chosen on half of the
  data, found 69 to 79 percent on the other half and was fooled 5 to 6 percent of the time.
- **Before changing it:** the looser rule is now being confirmed on new data that includes
  skewed answers, like prices. It goes live only if it stays within the limit.

### Accessibility checked on every release
- **Why:** organisations, and many universities, may only use tools that everyone can use.
- **How:** the release visit now runs axe-core, a checker for the WCAG 2.1 A and AA
  rules, on every page and on a finished result. It opens every folded part first. A
  fault stops the release.
- **Found and fixed:** blue words on a grey or blue tint were too pale, and a table wider than
  the page could not be scrolled from the keyboard.
- **Found by reading the code, because no checker sees it:** tables could only be
  sorted with a mouse, some notes appeared only when a mouse rested on them, and many titles
  were not marked as headings. All three are fixed.
- **Limit:** a checker finds only some faults. Nobody has tried the site with a
  screen reader yet.

### Pages that answer "who made this, and is my data safe?"
- **Why:** a careful visitor had nowhere to look. There was no privacy page, no
  contact, no version number, and a wrong address gave GitHub's own error page.
- **How:** new pages for privacy, about and contact, what is new, and licences, a page
  for wrong addresses, and a footer with the version and the exact commit. The problem
  form on GitHub asks people not to include data. `SECURITY.md` says what matters most.
- **Found while writing it:** the site passes on thirteen programs by other people, and
  three datasets that must be credited under their licence, and it mentioned none of
  them. The licence list is now read out of the packages themselves during the
  build, and a test fails if one is missing or if the runtime changes without it.
- **Said plainly:** one person runs this, nothing is certified, and the code has no
  licence yet. Results kept in the browser could be read by the author's other pages at
  the same address.

### Measuring the guess rule on four more kinds of data
- **Why:** the rule that says "could be luck" was only ever measured on answers with
  two classes. The site also predicts numbers and three or more classes, and tests
  in date order and by group, so nobody knew how often it was fooled there.
- **How:** the measurement now makes those four kinds of data too. Grouped and dated
  data is the hard case on purpose: the columns and the answer each have a pattern
  within a group or over time, but not a shared one.
- **Decided before seeing results:** the limit stays at 10 percent of useless models.
- **Also:** two lines in `advisor.py` that could never run were removed.
- **Checked by:** a short run of eight datasets. The full run is on GitHub, and its
  result gets its own entry.

## 1 January 2027: rows that belong together

Many small research files hold several rows for one person. Mixing them lets a
model recognise the person instead of learning anything true of the next one.

### Kept results can move to another device, without accounts
- **Why:** the author asked whether people should log in, so that the site knows
  them on any device. Accounts would remember only a short list of scores, and
  would mean storing email addresses and column names for people who chose this
  site because nothing leaves their computer. A file gives the useful part.
- **How:** "Save to a file" writes the kept results, and "Open results you saved on
  another device" adds them in another browser, by date and without doubles.
  The box is there even when nothing has been kept, as on a new device.
- **Safety:** a file can come from anyone. Each result is checked, and only known
  parts are used. Text is shown and never run, also in the CSV download. A
  wrong, damaged or very large file is refused with a reason, and nothing
  already kept is lost.
- **Changed after looking at it:** a long label pushed the scores off the edge of
  the table, so they now come before the description of the model.
- **Checked by:** the release visit saves, removes, opens twice and removes again.
  A file holding a web page command was opened in a real browser, and it was
  shown as text.

### A stricter rule, and "could be luck"
- **Correction:** the entry "A useless model is no longer recommended" says the
  fix was fooled 6 to 9 percent of the time. That was true of one simple
  classifier. With the models the site runs, it was 18 to 21 percent.
- **How:** the target was written down before the results were seen: recommend at
  most 10 percent of useless models, and of the rules that manage this take the
  one that finds the most real signal. It was chosen on half of 4 931 made-up
  datasets and checked on the other half. The gain must now be 2.5 times its
  error, or 4 times when no rows were set aside.
- **Result on the other half:** 6 to 7 percent of useless models recommended at
  300 rows, and 2 to 5 percent at 100. A clear signal is still found 97 percent
  of the time at 300 rows, but only 44 to 49 percent at 100.
- **So there is a third answer:** a model that passes only the earlier rule is
  shown as "not by enough to rule out luck". At 100 rows that covers another 39
  percent of clear signals. Useless models get it 11 to 17 percent of the time.
- **Not measured:** answers that are numbers, more than two classes, date order
  and grouped rows.

### Measuring the guess rule with the real models
- **Why:** the 6 to 9 percent in the entry below came from one simple classifier.
  The site tries three or four models and several changes for each, and every
  try is another chance to be lucky. Asked for by the author.
- **How:** `guess_rule_models.py` runs the advisor itself on made-up data and
  keeps the raw scores, so that any rule can be judged without running it
  again. A workflow started by hand runs it on GitHub, because one run took
  about 20 seconds on the author's laptop and thousands are needed.

### A useless model is no longer recommended
- **Why:** found while testing groups. The site compared every model with always
  giving the same answer. Macro-F1 scores that near 0.33 for two even classes,
  and random guessing near 0.5, so a model that had learned nothing nearly always
  passed. This was live from the launch, on every classification test.
- **How:** a model must now beat the better of the two ways of guessing, in the
  rounds and again on the rows set aside. With no rows set aside, its gain must
  be twice its error. The page and report name the guess that was used.
- **How often it is fooled:** measured on made-up data with nothing to learn, 800
  or more datasets a size. The old rule endorsed 86 to 100 percent of them, and
  the new one 6 to 9 percent. The price is that a clear signal in 100 rows is
  called useful 71 percent of the time, down from 99. At 300 rows it is 99
  percent. `browser/tests/guess_rule.py` repeats the measurement, with a simple
  classifier standing in for the real models.
- **Rejected:** loosening my first test when it failed. That failure is what
  showed that winning the rounds alone let one useless model in six through.
- **Also:** the "Remove" buttons in the kept results moved to the front, because
  a longer text had pushed them out of sight again.

### The page offers to keep rows together
- **Why:** most people will not know this problem exists, so the site has to
  raise it.
- **How:** a heading such as `patient_id`, or a text column with many repeated
  values, gets a button in the data check. Any other repeating column can be
  chosen from a list beside the test. The page explains when mixed rows are the
  better test, and leaves the choice to the visitor. Rows without a group are
  left out and counted. The report and draft text describe a grouped test.
- **Warning added:** with fewer than 30 groups set aside, the page says the score
  could easily have been different and shows the average from the rounds.
- **Checked by:** the made-up patients in a real browser. Nothing could be learned
  about them, yet mixed rows scored 0.97. Kept together, the rounds averaged 0.50.
- **Found:** the page still recommended a model there. That is fixed separately.
- **Also:** guide, README and user journeys.

### Keeping groups together: the working part
- **Why:** this was the largest way left for the site to give a score that is far
  too good without saying so. Asked for by the author.
- **How:** rows that share a group are never on both sides of a split, in the
  rounds or in the rows set aside. The downloaded script does the same. Date
  order and groups now share one scoring loop, which still uses the engine's
  pipeline and metrics. Fewer than five groups, or an answer found in only one
  group, is refused with the reason.
- **Left out on purpose:** groups and date order at once. Doing both well needs
  more rows than most small files have.
- **Checked by:** made-up patients with nothing to learn except who they are. A
  random forest scored above 0.95 with rows mixed and below 0.65 with patients
  kept together. The script gives the page's score in four cases.
- **Learned while testing:** a real pattern scored between 0.76 and 1.0 on the 12
  patients set aside, depending only on the seed. The page will have to say
  that a score from few groups is uncertain.

## 31 December 2026: understanding the answer

The site could check, test, write up and predict. It could not say what the
data looks like, which columns matter, where the model goes wrong or whether it
would work on later data. Those are the questions a supervisor asks.

### Keep results and compare them
- **Why:** people test several versions of their data, and each new test wiped the
  last one off the page.
- **How:** "Keep this result" saves names, scores and the choices made in this
  browser. Rows are never saved, nothing is saved without the button, and each
  entry can be removed. Only results for the same file and answer share a table.
- **Limit stated on the page:** picking the best of many tries flatters its score.
- **Changed after looking at it:** the "Remove" buttons were off the right edge.
  The first fix, shorter headings, was not enough and was public briefly. Two
  columns are now gone, and the release visit checks that the table fits.
- **Checked by:** keeping two results, reloading, removing one and then all, in a
  real browser. Blocked or damaged storage is tested too.
- **Also:** the guide, README and user journeys now cover all of this section.

### The page can test in date order
- **Why:** the working part needed a way in, and wording that stays true. The
  report used to say rows were mixed in every case.
- **How:** a column of dates now gets a "Test in date order" button in the data
  check. `dates.js` works out from the values whether day or month comes first,
  says when it had to assume, and refuses a column that mixes the two. The dates
  it read are shown as a range, so a wrong reading can be seen. Page, report and
  draft text all describe the test that was run.
- **Left out on purpose:** comparing with "repeat the last known value". A
  forecaster should do that, so the page says it does not.
- **Checked by:** made-up climbing prices in a real browser. Mixed rows gave an
  error of 1.6; date order gave 54.5 on the same file and model.

### Testing in date order: the working part
- **Why:** the site warned that scores on dated rows are too hopeful and then left
  the visitor with no way to do it properly.
- **How:** with rows sorted oldest first, the latest fifth is set aside and each
  round learns from the past and is tested on what came next. The study's engine
  only has shuffled rounds and is frozen, so the advisor has its own loop, using
  the engine's pipeline and metrics. The "same answer every time" score is judged
  on the same later rows. The downloaded script sorts by date too.
- **Checked by:** a climbing price, where mixing the rows makes the error look
  more than three times smaller than it is; a check that no round learns from a
  later row; and the script giving the page's score for four date styles.

### The page shows where the model goes wrong and which columns matter
- **Why:** the working part was finished, but nobody could see it. These are the
  first two questions anyone asks after "how good is it".
- **How:** `understand.js` draws a table of real answers against predictions, or a
  chart for number answers, and a bar for each column. Both are in the report.
  Each opens with one plain sentence. Files too small to set rows aside get a
  reason, not an empty space.
- **Changed after looking at it:** the first sentence said the model "relies most
  on" the columns that passed the test. On the heart example `sex` had a larger
  but less certain drop than `thal`, so that was not true. It now says "clearly
  relies on", and uncertain columns have grey bars.
- **Checked by:** both kinds of example in a real browser, desktop and phone.
- **Also:** the release check failed once because it read the column summary
  before the browser had drawn it. The site was fine; the check now waits.

### Summary of every column
- **Why:** a table describing the data is usually the first one in a write-up,
  and the site had all the numbers but showed none of them.
- **How:** `describe.js` gives the count, gaps, mean, spread and quarters of each
  number column, and the common values of each category. It is on the page, as a
  CSV to download, and in the report. It is worked out only when opened.
- **Checked by:** comparing every figure with pandas on the heart example.

### GitHub visits the site in a real browser before and after each release
- **Why:** clicks were only ever tested by hand on one laptop, and its internet
  connection failed during the last live check. More frequent releases need a
  safety net that does not depend on that.
- **How:** `browser/tests/visit.mjs` opens every page on a desktop and a phone,
  plants a problem in a file, runs a test on an Excel file, and downloads the
  script, report and predictions. A failure stops the release. The same visit
  then runs on the public address.
- **Also:** a check that has started on `master` is now allowed to finish. When
  several pushes wait behind it, GitHub runs only the newest of them.

## 31 December 2026: more useful to someone with a dataset

The site answered "which steps help?", and the answer is often "none". People
with a dataset also need to know whether the data is sound, what to write
about it, and what the model says about new cases. The audience chosen is
students and researchers with one small dataset. That is a judgement; no users
have been asked yet.

### Guide and user journeys brought up to date
- **Why:** they still described the site before the data check, the report,
  predictions and Excel files.

### Excel files can be opened
- **Why:** asked for a more useful tool. Many people keep data in Excel and do
  not know how to save a CSV.
- **How:** `xlsx.js` reads the cells, dates and sheet names of an `.xlsx` file.
  With several sheets it starts on the first one that holds a table and lets the
  visitor choose another. The script then reads the same sheet. Downloads use
  the number style of the visitor's computer, so they open properly in Excel.
- **Decided against:** a ready-made library, because the page loads no
  third-party scripts. Old `.xls` files and files with a password are refused,
  with the way to fix it.
- **Checked by:** a workbook saved by Excel itself, with dates, a formula,
  `#N/A`, blank rows and a hidden sheet. It gives the same columns as a CSV of
  the same cells.

### The downloaded script copes with TRUE and FALSE columns
- **Why:** found while testing Excel files. pandas reads such a column as a type
  that scikit-learn refuses, so the script would have stopped with an error,
  for a CSV as well.
- **How:** the script reads categories as text, which is what the page does.

### Predictions for a second file
- **Why:** asked for a more useful tool. Until now the last step needed someone
  who could run Python. Now a person who does not write code can use the result.
- **How:** the recommended pipeline is fitted again on every row given, those
  set aside included, and fills in the answer for a second file. That file is
  read by the first file's rules, so a code such as 007 stays text. Rows with
  values the model never met are counted and named.
- **Decided against:** a percentage beside each prediction, which would look
  more certain than it is. Nothing is offered when the model is no better than
  guessing.
- **Checked by:** the predictions equal those of the downloaded script on the
  same rows. A browser run covered a wrong file, an impossible age and the
  download.

### Report and draft text for a finished test
- **Why:** asked for a more useful tool. Students and researchers must write up
  what they did, and that is harder than running it.
- **How:** `report.js` turns the result already on the page into a report that
  opens without the internet, and a draft of the methods and results in words.
  It works nothing out again, so the two cannot disagree. The page and the
  report both tell the reader to check it, use their own words and follow their
  institution's rules on declaring tools.
- **Checked by:** tests that look for each number in the text, a file whose
  column names contain code, and a real run whose report was opened and read.

### The downloaded script mixes the rows before testing
- **Why:** found while writing the methods text, which says the rows are mixed.
  The site did that, but the script did not for number answers. A file sorted by
  its answer would have scored far worse in the script than on the page.
- **How:** the script now names its folds, shuffled, with a fixed seed.
- **Checked by:** a sorted file, which has to score well.

### Data check when a file opens
- **Why:** asked for a more useful tool. A problem in the data can make every
  score misleading, and this helps people who never run the test. It needs no
  download.
- **How:** `health.js` looks for columns that give the answer away, copied and
  contradicting rows, small groups, empty and twin columns, numbers stored as
  text, codes such as 999, mixed spellings and dates. Each finding says why it
  matters. Buttons leave out a column or the copies, and nothing changes
  without one. The downloaded script leaves copies out too when asked.
- **Checked by:** planted problems in test files, no false alarm about leaked
  answers on the three examples, and the original horse data from OpenML.
- **Found on the way:** the note beside the horse example said its lesion codes
  are zero "exactly when there is no lesion". They are not: 65 of the 67 horses
  with a zero code had no lesion, but so did 71 others. The note is corrected.
  Removing those columns stands, because they are recorded after the diagnosis.
- **Limit:** only a column that gives away nearly the whole answer is reported.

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
