# Card Scanner

A personal Android app, in the spirit of ManaBox, for scanning **Magic: The Gathering**, **Pokémon** and **Riftbound** cards, tracking a collection with prices, and sharing a trade or sale list by link.

## Plan

1. **Card data and prices** (this folder: `data/`). Done.
2. **Scanner app** (`app/`): Expo / React Native, Android. Done, needs testing on a real phone.
3. **Collection**: binders, quantities, price history, CSV export.
4. **Share links**: a free web page listing cards marked for trade or sale.

## Card data (`data/`)

Prices and the card list come from TCGplayer, through the free daily mirror at [tcgcsv.com](https://tcgcsv.com) (TCGplayer stopped granting new API keys). Magic cards are also linked to their [Scryfall](https://scryfall.com) id for images.

A GitHub Action (`.github/workflows/data.yml`) runs daily at 20:40 UTC and publishes to the `data-latest` release:

| File | Contents |
| --- | --- |
| `manifest.json` | build time, TCGplayer price time, and file sizes and hashes per game |
| `<game>-catalog.json.gz` | `sets`: `[groupId, abbreviation, name, released]`; `cards`: `[productId, name, groupId, number, rarity, scryfallId]` |
| `<game>-prices.json.gz` | `prices[productId][finish] = [low, market]` in USD |

`<game>` is `mtg`, `pokemon` or `riftbound`. Finishes are TCGplayer's names (`Normal`, `Foil`, `Holofoil`, `Reverse Holofoil`, ...). Only singles (products with a collector number) are included.

A dated copy of each day's prices goes to a monthly `prices-YYYY-MM` release, so the app can fill in price history for days it missed. TCGplayer card images are at `https://tcgplayer-cdn.tcgplayer.com/product/<productId>_400w.jpg`.

Run it locally (Node 22.18 or newer):

```sh
cd data
npm test
npm run build:sample   # 3 sets per game, quick
npm run build          # everything, about a minute plus the Scryfall download
```

Data and images belong to their publishers and TCGplayer. Thanks to tcgcsv.com and Scryfall.

## Android app (`app/`)

**Install:** on your Android phone, open the [latest release](../../releases/tag/app-latest), download `card-scanner.apk` and open it. Android will ask you to allow installs from your browser the first time. New builds install over the old one and keep your collection.

**First run:** open the **Card data** tab, pick your games and tap **Download card data** (about 5 MB, a minute or so to save). After that, scanning works offline and prices refresh once a day when you open the app.

**Scanning:** it's a live scanner, with no shutter button. Hold a card in the frame.
- A box snaps onto the card and follows it. It turns green when the card is read and orange when it is not sure. The card does not have to line up with the frame.
- A card it is sure of goes straight into the list, and the running count and total value show at the top.
- If it can read the name but not the exact printing, the card is added as the newest printing and marked "check printing" in orange. Tap it in the list to pick the right one.
- If it can't tell which card it is, scanning pauses with a "Which card is this?" panel. Pick the card, or tap Rescan to try again.
- The line under the frame shows what the camera read (name, number, set code), so misreads are easy to spot.
- Foil, condition, light and pause are along the top. **Add to collection** saves the list.

**Opening packs:** tap **Open packs** on the Scan tab and enter what you paid. Scan a pack, tap **Next pack**, and repeat. The bar shows this pack's value and how close the whole box is to paying for itself; tap it for every pack's total and best pull, or to share the result. Cards you save along the way still count.

**Browse:** every set for each game, newest first, plus name search across all cards. Tap a card for its prices by finish, a TCGplayer link, and a quick add to your collection.

**How it reads cards:** VisionCamera with Google ML Kit text recognition reads every few camera frames on the phone, picking up the card name and collector number (plus the set code on Magic cards). `src/lib/match.ts` scores those against the card database. Simulated scans against the real catalogs (`npm test`) currently pick the right card 93% of the time for Magic, 98% for Pokémon and 97% for Riftbound, with no confident wrong picks; real photos will differ.

**Build:** every push to `main` that touches `app/` builds a release APK in GitHub Actions (`.github/workflows/android.yml`) and publishes it to the `app-latest` release. Pull requests get the APK as a run artifact. The APK is signed with React Native's standard debug key unless the repo secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` are set.

Local development needs Android Studio: `cd app && npm install && npx expo run:android`.
