# SSL Watch

Live: https://ssl-watch-demo.vercel.app

For people who look after many websites. SSL Watch puts every SSL certificate in one table, shows which ones need attention, and adds renewal dates to your calendar.

Let's Encrypt [stopped sending expiry emails](https://letsencrypt.org/2025/06/26/expiration-notification-service-has-ended) in June 2025, so a missed renewal is easier than it used to be.

## Features

**Without an account**
- Check any public site: issuer, chain, key, TLS version, fingerprint and six pass or fail checks with fix advice
- 16 public test sites, some broken on purpose, and a self-test that compares results with known answers

**With an account**
- A private table of up to 100 websites, added by pasting a list
- Client names, search, filters and a CSV report
- A calendar link for Google, Apple and Outlook with reminders 30, 14, 7 and 1 day before expiry. It's built from live checks, so dates move when a certificate is renewed

Each certificate is drawn as a seal, using the engraved line patterns found on banknotes. The pattern comes from its SHA-256 fingerprint, and each kind of failure breaks it differently.

## Run it

    npm install
    npm test
    npm run dev

`npm run dev` also runs the functions in `/api`. Local accounts are kept in memory and disappear when the server stops. On Vercel, connect a **private** Blob store to the project and accounts are saved there.

## How accounts are protected

- Passwords are hashed with scrypt and a separate salt for each account
- The session is a random token in an HttpOnly, Secure, SameSite cookie. Only its hash is stored, and signing out deletes it
- Changes are accepted only from the site's own pages
- A wrong password and an unknown email get the same answer
- A recovery code shown once replaces "forgot password" emails

## Tests

`npm test` covers certificate rules, accounts, sessions, privacy between accounts, saves that happen at the same moment, and the calendar file. The checker tests start real TLS servers, so they need `openssl`.

## Limits

- It doesn't check revocation. A revoked certificate that is otherwise fine shows as working
- It checks port 443 only, and refuses private network addresses
- It sends no email, so email addresses aren't verified
- Sign-in limits are kept per server, so they slow guessing down but don't stop it completely
