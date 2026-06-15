# Muziekje — Spotify → Qobuz migratie

Lokale tool om je volledige Spotify-bibliotheek (playlists, liked songs, opgeslagen
albums en gevolgde artiesten) **eenmalig** over te zetten naar Qobuz. Draait alleen op je
eigen machine; je credentials gaan nergens heen behalve de officiële Spotify-API en de
Qobuz-API.

## Hoe het werkt

1. **Spotify verbinden** — OAuth (PKCE), read-only scopes.
2. **Qobuz verbinden** — login met je gewone Qobuz-account.
3. **Ophalen** — je hele bibliotheek wordt lokaal in SQLite opgeslagen, inclusief ISRC-codes.
4. **Matchen** — elk nummer wordt in Qobuz gezocht: eerst op **ISRC** (betrouwbaar), anders
   fuzzy op artiest + titel + duur, met een confidence-score.
5. **Review** — onzekere matches kijk je na en kies je de juiste, of sla je over.
6. **Overzetten** — favorieten + playlists worden in Qobuz aangemaakt. Idempotent: opnieuw
   draaien voegt niets dubbel toe.

## Setup

```bash
npm install
cp .env.local.example .env.local   # vul SPOTIFY_CLIENT_ID in
npm run dev
```

Open daarna http://127.0.0.1:3000

### Spotify-app aanmaken
1. Ga naar https://developer.spotify.com/dashboard en maak een app.
2. Voeg deze **Redirect URI** exact toe:
   `http://127.0.0.1:3000/api/auth/spotify/callback`
3. Kopieer de Client ID naar `SPOTIFY_CLIENT_ID` in `.env.local`. (Geen client secret nodig —
   we gebruiken PKCE.)

### Qobuz
Geen registratie nodig. Je logt in de UI in met je Qobuz e-mail + wachtwoord. De `app_id`
wordt automatisch uit de Qobuz-webplayer gehaald; lukt dat niet, zet dan `QOBUZ_APP_ID`
handmatig in `.env.local`.

## Let op
- De Qobuz-kant gebruikt de **officieuze** API (zoals Soundiiz/streamrip). Dat werkt prima
  voor persoonlijk gebruik maar kan wijzigen. Bij fouten: opnieuw verbinden of `app_id`
  handmatig zetten.
- Niet elk nummer staat in Qobuz (catalogusverschillen). Die zie je in de review-stap.

## Stack
Next.js (App Router) · TypeScript · better-sqlite3 · Tailwind.
Lokale state staat in `data/migration.db` (gitignored). Verwijder die map voor een schone start.
