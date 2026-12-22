---
description: "Creating the first account, choosing language and areas, entering body data and setting up AI: how to start with Trackalizer."
---

# First steps

## The first account

On the first visit the sign-in page shows **No account yet? Create the first account**. Enter
name, the **setup code**, email and a password of at least 12 characters. The server prints the
setup code to its log on start as long as no account exists (`docker compose logs trackalizer`,
line "Setup code for the first account"); if you set `SETUP_TOKEN`, that is the code. So only
someone who can see the server's log creates the first account. This first account becomes admin. After
that sign-up is closed; you create further accounts under **System settings → Users** (see
[More people](#more-people)).

## Language and colour scheme

Trackalizer comes in German and English, with a light and a dark colour scheme. Until you choose,
it follows your browser's language and colour scheme. You can change both in the profile menu at
the top right, and already on the sign-in page. The choice applies to this browser.

## Choosing areas

Under **Profile → Areas** you switch off areas you do not need. You can pin up to three areas:
on the web they always sit in the top bar, in the app in the tab bar at the bottom. The others
are under **More**. Set the order with the arrows. This applies to web and app alike; in the app
you reach the same setting with the gear at the top right.

The **Overview** shows one tile per enabled area, for example today's calories, the latest weight,
the next dates and your favourite contacts.

<Shot name="profile-areas" alt="Areas in the profile: switch on and off, pin and sort" />

## Body data

For automatically calculated nutrition goals Trackalizer needs your sex, birth date, height and
activity level. Enter them under **Profile → Body data**, where you also choose the formula for
the basal metabolic rate. More under [Goals](../areas/nutrition#goals).

## Security

Under **Profile → Security**:

- **Change the password.** Other signed-in devices are signed out afterwards. API tokens, connected
  AI apps, passkeys and the calendar address stay valid. If someone else had access, remove them
  too: tokens and AI apps under **Profile → API tokens**, passkeys here, the address under
  **Calendar → Manage calendars**.
- **Two-factor sign-in.** After the password Trackalizer also asks for a 6-digit code from an
  authenticator app, such as Aegis, 2FAS or your password manager. To set it up you scan a QR
  code, enter the first code and get backup codes. Keep them safe; they are shown only once. When
  signing in you can trust a device for 30 days.
- **Passkeys.** Sign in without a password, with fingerprint, face or a security key. Passkeys
  need HTTPS and are bound to the domain. Add one per device; you can rename and remove them.

Under **Profile → Devices & sign-ins** you see which devices are signed in and sign out single
ones or all others. Below is the sign-in history of the last 180 days, failed attempts included.

## Setting up AI (optional)

Some features use an AI model: estimating dishes from a photo or description, copying nutrition
labels, reading values from the scale app's image, receipts, odometers and fuel pumps. Trackalizer
uses your own API access for this, and the provider bills you directly. Anthropic (Claude) is
supported for now.

Under **Profile → AI**, tick **Enable AI features**, enter your API key and choose model and
thoroughness. **Test connection** checks the key. You can choose a model per feature; for copying
labels a small, cheap model is usually enough. Without AI these buttons are simply hidden and
everything else works as usual.

The AI never saves anything by itself: you always review the result first.

## More people

As admin you create further accounts under **System settings → Users** (name, email, password)
and pass the password on. The person can change it in their profile afterwards. Every account sees
only its own data. Shared are the food data from Open Food Facts; the other accounts' own foods and
dishes show with "by …" and can be used, but only their owner can change them.

Here you can also set a new password or disable an account. Accounts cannot be deleted; disabling
one keeps its data. A new password signs the account out on every device. With the box below it
ticked (the default) every other access is deleted as well, e.g. when someone else got into it:
API tokens, connected AI apps, passkeys and the calendar address. The person sets them up again
afterwards, and devices trusted for two-factor sign-in ask for the code again. Only admins see the
system settings (users, backup, app, connections, log).

## Next

- Install the [Android app](./android-app), for barcodes, Health Connect and reminders.
- Start with [nutrition](../areas/nutrition).
