# Security policy

Trackalizer stores personal data: health and body measurements, calendars, finances and depots.
Please report security problems privately, so that they can be fixed before they become public.

## Reporting a vulnerability

**Do not open a public issue.** Instead, use one of these:

1. **GitHub private vulnerability reporting** (preferred): on the repository page, open
   *Security → Report a vulnerability*.
2. **E-mail** to **security@trackalizer.de**.

Please include what you found, the version or commit you tested, steps to reproduce, and what an
attacker could do with it. A proof of concept helps but is not required.

## What to expect

- An acknowledgement within **7 days**.
- An assessment and, if confirmed, a plan for the fix. Trackalizer is maintained by one person in
  their spare time, so a fix may take a few weeks; you will be kept informed.
- Once a fix is released, a GitHub security advisory credits you by name, unless you prefer to
  stay anonymous.

Please give us a reasonable time to fix the problem before you publish details.

## Supported versions

Only the latest release receives security fixes. Trackalizer is in alpha: a fix may come with a
new minor version rather than a patch for an older one.

## Scope

In scope, for example:

- Bypassing sign-in (password, passkeys, two-factor), sign-up restrictions or session handling.
- One user reading or changing another user's data, or a normal user gaining admin rights.
- Accessing the MCP server or the calendar feeds without a valid token.
- Reading stored secrets (connector tokens, the auth secret) or backups you should not see.
- Problems in the Docker image or the Android app as shipped (e.g. code updates, app lock).

Trust boundary of the Android app: it runs the JavaScript it loads from its update address (the
`TRACKALIZER_URL` it was built with). Code updates are not signed, so whoever controls that
address, its TLS termination or the contents of the server image runs code in the app, with
access to its session. The app warns when it signs in to another server than its update server,
and the server warns when an uploaded APK names another update address.

Out of scope:

- Installations that ignore the documented setup, e.g. served over plain HTTP on the internet
  or with a wrong `PUBLIC_URL` / `TRUSTED_ORIGINS`.
- Vulnerabilities in connected services (Paperless, Polar, Open Food Facts …), unless Trackalizer
  makes them worse. Please report those to their maintainers.
- Denial of service by flooding the server, and findings from automated scanners without a
  working attack.
