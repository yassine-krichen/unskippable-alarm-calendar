# App lock

A **privacy screen**: it keeps somebody who picks up your phone, or sits down at your computer, from reading your
calendar. It is not encryption. Whoever can open the app's files, a debugger or your operating system account can get
past it, and a four-digit PIN has only 10,000 values. For protection against that, lock the phone or the computer itself.

## What it does

- Set a four-digit PIN in **Settings, Privacy**. On Android a fingerprint or face can open it too; the PIN always works.
- The app locks every time it starts, and after the time you choose without a touch or a key (five minutes to begin with;
  "As soon as I leave" locks when the app goes to the back or the window is closed).
- After three wrong tries it waits: 30 seconds, then 1, 5, 15 and 60 minutes. The wait survives a restart.
- On Android the recent apps screen shows no picture of the app while a PIN is set.

## Alarms are not behind it

Alarms ring in a window (desktop) or screen (Android) of their own, and **can be answered without unlocking**. While the
app is locked it keeps running behind the curtain, so new alarms are still scheduled and answers still saved.

**Hide titles and notes on alarms** is a separate switch, useful without a PIN as well. The alarm screen and the quiet
notifications then say "Alarm", or "Prayer" for a prayer, instead of the title, the notes and your smallest version.

## Forgotten PIN

**I forgot my PIN** sends a sign-in code to your email address. The right code takes the lock off; set a new PIN in
Settings. You are not signed out for it, because that would stop your alarms. It needs a connection.

Signing out removes the PIN from the device, since whoever signs in next needs one of their own.

## Where it is kept

On this device only, never in the database: a random salt and the PIN stretched with PBKDF2 (SHA-256, 310,000 rounds), the
number of wrong tries and your choices, in the app's local storage under `alarm-calendar.lock`. The PIN itself is stored
nowhere. Android's own prompt checks the fingerprint or face; the app only hears yes or no.

If the stored lock cannot be read the app opens. A lock nobody can open would be worse for a privacy screen, and the
alarms matter more.
