# Security

## What matters most here

Pipeline Lab promises that a visitor's file never leaves their computer. Anything
that breaks this promise is the most serious kind of problem, for example:

- a way to make the site send data, or contact another address;
- a file, or a file of kept results, that runs as code in someone's browser;
- generated code that does something the visitor did not ask for;
- a change to the files the site delivers.

## How to report

Open an [issue](https://github.com/Colile1/pipeline-lab/issues/new) that says you found
a security problem and how you can be reached. Leave out the details, because issues
are public. Never include real data.

One person maintains this project in their own time. There is no reward scheme
and no promised reply time. Only the live version is supported.

## What is already done

- There is no server and no account, and the pages may only connect to their own address.
- The Python runtime is served from the same address, and every file in it is checked
  against a recorded SHA-256 when the site is built.
- Every release is opened in three real browsers first. A request to any other site stops it.
- The build tools are pinned to exact commits, and CodeQL scans the code every week.
