#!/usr/bin/env node

const { program } = require('commander');
// google-play-scraper is ESM; use dynamic import to interop from CJS
async function loadGPlay() {
  const mod = await import('google-play-scraper');
  return mod.default || mod; // support different interop shapes
}

const DEFAULT_BANK_JAGO_ID = 'com.bankjago';

async function fetchAppDetails(gplay, appId) {
  const app = await gplay.app({ appId });
  return app;
}

async function fetchReviews(gplay, appId, { numReviews, sort }) {
  const sortMap = {
    new: gplay.sort.NEWEST,
    helpful: gplay.sort.HELPFULNESS,
    rating: gplay.sort.RATING,
  };

  const allReviews = await gplay.reviews({
    appId,
    sort: sortMap[sort] ?? gplay.sort.NEWEST,
    num: numReviews,
    throttle: 10,
  });

  return allReviews.data;
}

async function findBankJagoAppId(gplay, explicitAppId) {
  if (explicitAppId) {
    return explicitAppId;
  }

  // Try the known default first
  try {
    await gplay.app({ appId: DEFAULT_BANK_JAGO_ID });
    return DEFAULT_BANK_JAGO_ID;
  } catch (_) {
    // ignore and try search fallback
  }

  const queries = ['Bank Jago', 'Jago', 'Jago Bank', 'Jago - Mobile Banking'];
  const candidates = new Map();
  for (const term of queries) {
    try {
      const results = await gplay.search({ term, num: 15 });
      for (const r of results) {
        if (!candidates.has(r.appId)) {
          candidates.set(r.appId, r);
        }
      }
    } catch (_) {}
  }

  // Prefer apps whose developer/title include 'Jago'
  const preferred = Array.from(candidates.values()).filter((r) => {
    const dev = (r.developer || '').toLowerCase();
    const title = (r.title || '').toLowerCase();
    return dev.includes('jago') || title.includes('jago');
  });

  const choice = (preferred[0] || Array.from(candidates.values())[0]);
  if (!choice) {
    throw new Error('Bank Jago app not found via search');
  }
  return choice.appId;
}

async function main() {
  program
    .name('scrape-bank-jago')
    .description('Scrape Google Play data for Bank Jago app')
    .option('-r, --reviews', 'Also fetch reviews')
    .option('-n, --num-reviews <n>', 'Number of reviews to fetch (max ~2000)', parseInt, 50)
    .option('-s, --sort <sort>', 'Review sort: new|helpful|rating', 'new')
    .option('--app-id <id>', 'Explicit Play Store appId to fetch')
    .option('-j, --json', 'Output JSON only (no pretty text)')
    .parse(process.argv);

  const options = program.opts();

  const gplay = await loadGPlay();
  const appId = await findBankJagoAppId(gplay, options.appId);
  const details = await fetchAppDetails(gplay, appId);

  let result = { details };

  if (options.reviews) {
    const reviews = await fetchReviews(gplay, appId, {
      numReviews: options.numReviews,
      sort: options.sort,
    });
    result.reviews = reviews;
  }

  if (options.json) {
    process.stdout.write(JSON.stringify(result, null, 2));
    return;
  }

  // Pretty print a concise summary
  console.log(`App: ${details.title}`);
  console.log(`Developer: ${details.developer}`);
  console.log(`Installs: ${details.installs}`);
  console.log(`Score: ${details.score} (${details.ratings} ratings)`);
  console.log(`Price: ${details.priceText}`);
  console.log(`Updated: ${details.updated}`);
  console.log(`Version: ${details.version}`);
  console.log(`Min Android: ${details.androidVersionText}`);
  console.log(`Content Rating: ${details.contentRating}`);
  console.log(`Genres: ${(details.genres || []).join(', ')}`);
  console.log('---');
  console.log(details.summary || details.description?.slice(0, 300) || 'No description');

  if (options.reviews) {
    console.log('\nReviews sample:');
    for (const r of (result.reviews || []).slice(0, 5)) {
      console.log(`- [${r.score}★] ${r.userName}: ${r.text?.slice(0, 140) || ''}`);
    }
  }
}

main().catch((err) => {
  console.error('Error:', err?.message || err);
  process.exitCode = 1;
});
