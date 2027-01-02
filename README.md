# vocab-trainer

Vocab trainer to learn Finnish. Plain HTML, CSS and JavaScript with no build step.

**Open the app: https://sami-raboun.github.io/vocab-trainer/**

Words are stored in IndexedDB in your browser and never leave the device unless you export them.

## Run it

```sh
npm start   # http://localhost:8123
npm test    # training and backup rules
```

There is nothing to install. `npm start` needs Python 3.

## How training works

- **All words**: every word, shuffled.
- **New**: words you have never trained.
- **Struggling**: a wrong answer puts a word here. Two right answers in a row take it out.

## Code

- `js/training.js`: training rules
- `js/grammar.js`: A1 grammar reference data, practice decks, and grammar progress rules
- `js/backup.js`: JSON export and import format
- `js/db.js`: IndexedDB storage (`words` and `grammarProgress`)
- `js/app.js`: user interface
- `fonts`: [Newsreader](https://github.com/productiontype/Newsreader) and [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), both under the Open Font License
- `vendor/idb`: [idb](https://github.com/jakearchibald/idb) 8.0.4, copied from npm
