const { syncFromTelegram } = require('./lib/scraper');

const target = Number(process.argv[2]) || 180;
const mode = process.argv[3] || 'initial';

(async () => {
  console.log(`Starting Telegram scrape (mode=${mode}, target=${target})...`);
  const start = Date.now();
  const res = await syncFromTelegram({ mode, targetCount: target });
  const sec = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`Done in ${sec}s:`, res);
})();
