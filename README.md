# Jeopardy 2026

Jeopardy för fest. Brädet visas på TV:n, varje spelare har en svarsknapp på sin telefon och spelledaren styr från sin egen telefon.

- **TV:n** visar reglerna, brädet, ledtråden, vem som tryckte först och poängen.
- **Lagen** går med via en QR-kod. Den som är först i laget väljer lagnamnet. Knappen tänds när ett kort öppnas, och den som trycker först får svara.
- **Spelledaren** bläddrar genom reglerna, väljer kort, ser det rätta svaret och dömer rätt eller fel. Svaret skickas aldrig till TV:n eller spelarna förrän spelledaren väljer att visa det.

## Starta

Du behöver [Node.js](https://nodejs.org) 20 eller senare på datorn som är kopplad till TV:n.

```sh
npm install
npm start
```

I terminalen står tre adresser, din spelledarkod och en QR-kod till din egen telefon.

1. Öppna `http://localhost:3000/tv` på datorn och klicka på **Helskärm och ljud**.
2. Skanna QR-koden i terminalen med din egen telefon. Då blir du spelledare. Koden visar rätt svar, så låt ingen annan skanna den.
3. Låt spelarna skanna QR-koden på TV:n. Telefonerna måste vara på samma wifi som datorn.
4. Tryck på **Gå till reglerna** när alla är med. TV:n visar en guide i fyra sidor som du bläddrar i från telefonen. Har alla spelat förut kan du hoppa över den.

Kommer telefonerna inte fram? Kolla att de inte är på ett gästnät, och att datorns brandvägg släpper in anslutningar till Node.

## Frågorna

Tryck på **Frågor** på spelledarsidan för att skriva kategorier, ledtrådar, svar och finalfråga. Allt sparas direkt. Med **Exportera fil** och **Importera fil** kan du spara frågorna eller flytta dem till en annan dator. Formen på filen finns i `fragor.exempel.json`.

Frågorna sparas i `data/`, som inte följer med till GitHub. Lägg inte in de riktiga frågorna i repot om det är öppet, för då kan alla läsa svaren.

## Regler

- Sex kategorier med fem kort var, 100–500 poäng.
- Svaret måste vara en fråga, till exempel ”Vad är Stockholm?”. Annars räknas det som fel.
- Rätt ger kortets poäng, och laget väljer nästa kort.
- Fel ger minuspoäng, och turen går till det andra laget. Så går det fram och tillbaka, och varje fel kostar.
- Spelledaren kan alltid avsluta kortet. Då får ingen poäng, men minuspoäng från felsvar står kvar. Samma lag väljer igen.
- I finalen gissar alla på ett tal. Det lag som är närmast får poängen, och ingen kan förlora några.
- Spelledaren kan alltid ångra, ändra poäng och byta vilket lag som väljer.

Startar datorn om fortsätter spelet där det var. Spelarna kopplas upp igen av sig själva.

## Inställningar

| Variabel | Vad den gör | Standard |
| --- | --- | --- |
| `PORT` | Porten som spelet körs på | `3000` |
| `ADMIN_KOD` | Egen spelledarkod | Slumpas första gången |
| `ADRESS` | Adressen i QR-koden, om datorns egen inte stämmer | Datorns adress på nätverket |
| `DATA_DIR` | Mapp för sparat spel och frågor | `data` |

Exempel: `PORT=8080 npm start`

## Testa koden

```sh
npm test
```

Reglerna ligger i `lib/game.js`, servern i `server.js` och de tre sidorna i `public/`.

Typsnitten Tilt Neon och Familjen Grotesk används enligt SIL Open Font License, se `public/fonts/`.
