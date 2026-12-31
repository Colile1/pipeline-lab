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
| Chooses a file | Row and column counts at once | Excel saved it with semicolons and decimal commas | Both are detected; a broken row is named by number |
| Picks what to predict | The last column, already selected | An ID column would spoil the result | ID, constant and free-text columns are ignored, with the reason |
| Reads the evidence | What happened on similar public datasets | Takes an average as a promise | Counts of "helped on 12 of 16", and a note on how to read them |
| Runs the test | Progress and time left | A 40 MB download on mobile data | The size is stated before she presses the button |
| Reads the answer | One sentence, then the scores | A lucky result looks like a discovery | The winner is scored on rows set aside at the start |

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
