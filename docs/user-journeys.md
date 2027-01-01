# Who the public site is for

The features on the public site exist because a step below needs them.
Anything that served no step was left out.

These journeys are the design assumptions. They have not yet been tested
with real users.

## Two people

**Thandi, a master's student with a dataset.** She has a CSV from her
department, a deadline and some scikit-learn. She has read that you should
"always scale your data" and wants to know if that is true for hers. She may
not upload the file anywhere, because it holds information about people.

**Pieter, who is hiring a junior data scientist.** He has three minutes and a
link from a CV. He wants to see that it works, understand what is clever about
it, and find something worth asking about.

## Journey 1: "Which steps should I bother with?" (Thandi)

| Step | She sees | What could go wrong | How the site answers |
|---|---|---|---|
| Opens the site | One question and a "Check your data" button | Unsure what it does | The first paragraph says what she gets back |
| Chooses a file | Row and column counts at once | It is an Excel workbook, or a CSV with semicolons and decimal commas | All are read; a broken row is named by number |
| Picks what to predict | The last column, already selected | An ID column would spoil the result | ID, constant and free-text columns are ignored, with the reason |
| Reads the data check | Problems, most serious first | One column gives the answer away, and she would not have noticed | It is named, with a button to leave it out |
| Has rows with dates | An offer to test in date order | Mixed rows make a forecast look far better than it is | Each round learns from earlier rows and is tested on later ones |
| Has six visits for each patient | An offer to keep each patient's rows together | The model recognises patients, and looks better than it is | No patient is on both sides of a split, and a score from few patients is called uncertain |
| Reads the evidence | What happened on similar public datasets | Takes an average as a promise | Counts of "helped on 12 of 16", and a note on how to read them |
| Runs the test | Progress and time left | A 40 MB download on mobile data | The size is stated before she presses the button |
| Reads the answer | One sentence, then the scores | A lucky result looks like a discovery | The winner is scored on rows set aside at the start |
| Is asked "which columns matter?" | A bar for each column, and a table of the mistakes | She reads it as cause and effect, or trusts a lucky bar | The page says it shows neither cause nor certainty, and greys the unclear ones |
| Tries another version of her data | Both results in one table | The best of many tries looks better than it is | A note says so beside the table |
| Moves from the lab computer to her own | Her kept results, after opening a file she saved | She expects to log in | The page says there are no accounts, and how to carry the file |
| Has to write it up | A report, and a draft of her methods section | She submits text she does not understand | She is told to check it, use her own words and follow her institution's rules |
| Has new cases | Predictions beside her own rows | She trusts every one of them | The test score is shown, and rows unlike the first file are counted |

**It worked when** she downloads a script that runs on her own machine, or
learns that the extra steps are not worth adding.

## Journey 2: "Is this person any good?" (Pieter)

| Step | He sees | What could go wrong | How the site answers |
|---|---|---|---|
| Opens the link | A page, immediately | Free servers can take a minute to wake | There is no server to wake |
| Wants to try it | "Try it with an example" | He has no CSV at hand | Three public datasets are one click away |
| Wonders if it is real | The research summary | Portfolio claims are cheap | Failed predictions and withdrawn results are on the page |
| Opens the code | Tests, a build badge and written decisions | Cannot tell what was hard | The README lists the trade-offs |

**It worked when** he can name one decision he wants to ask about.

## Journey 3: "Can I check this claim?" (either of them)

Findings states each result in words, then the test behind it. Explorer plots
any recorded measure against any choice and exports the rows. The full record
is a SQLite file in the engine's repository.

**It worked when** a number on the site can be traced to the rows it came from.

## Journey 4: "May we use this at work?" (someone who must approve it)

| Step | What they ask | How the site answers |
|---|---|---|
| Opens the site at work | Does it run in our browser? | Every release is tested in Chromium, Firefox and Safari's engine |
| Looks for the risk | Where does the data go? | Privacy says it stays on the computer, and how to check that |
| Thinks of colleagues | Can everyone use it? | Each release is checked for accessibility faults, and About says what has not been tested |
| Reads the small print | Who made it, and what is in it? | About, and Licences and credits |
| Imagines a bad day | What if it breaks, or is wrong? | A problem form, a version on each page, and a list of what it cannot do |
| Wants a private copy | May we run our own? | Only with permission: all rights are reserved. About says how to ask |

**It worked when** they can say yes or no without writing to the author.
