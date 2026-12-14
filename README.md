# Card Scanner

A personal Android app, in the spirit of ManaBox, for scanning **Magic: The Gathering**, **Pokémon** and **Riftbound** cards, tracking a collection with prices, and sharing a trade or sale list by link.

## Plan

1. **Card data and prices** (this folder: `data/`). Done.
2. **Scanner app**: Expo / React Native, Android first. On-device text recognition of name and collector number, single and binder scan modes, foil and condition.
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
