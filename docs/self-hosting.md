# Running Pipeline Lab inside an organisation

**First:** all rights are reserved, so you need the author's written permission to run your
own copy. Ask in an [issue](https://github.com/Colile1/pipeline-lab/issues). Using the public
site needs no permission. See [LICENSE](../LICENSE).

Some organisations block public sites, or want the tool on their own network. It is a
folder of files: there is no database, server program or account to run, and it
does not need the internet once it is in place.

## Build it

Follow "Run it yourself" in the [README](../README.md). The result is the folder `build/site`,
about 45 MB. Building needs the internet, to download the Python runtime and check it.

## Put it on a web server

- Any server that delivers files will do, at any address or subfolder.
- Use HTTPS.
- `.js` and `.mjs` files must be sent as `text/javascript`, and `.wasm` as `application/wasm`.
- The folder starts with a dot-file called `.pipeline-lab-site`. It can be left out.
- Opening `index.html` by double-clicking does not work. Browsers block it.

## Check it

```bash
npm install --no-save playwright axe-core
npx playwright install chromium
node browser/tests/visit.mjs https://tools.example.internal/pipeline-lab/
```

This uses your copy as a person would, and fails if any page contacts another
address. The same check runs on every release from a temporary local address, so
the site is known to work away from its public home.

## What still points to the public project

The links to the source code, licence sources and problem form go to other websites, and
open only when pressed. The page for wrong addresses, `404.html`, links to the
public site, so replace it.

## Keeping it current

There is no automatic update. Look at "What is new" on the public site, then build
again. Kept results live in each person's browser and are not affected by an update at the same
address.
