import YahooFinance from "yahoo-finance2";

const globalForYahoo = globalThis as unknown as {
  yahooFinance?: InstanceType<typeof YahooFinance>;
};

/**
 * Shared singleton Yahoo Finance client across all quote, history, dividend,
 * and ticker-validation services to avoid re-initializing cookie/crumb state.
 */
export function getYahooFinanceClient(): InstanceType<typeof YahooFinance> {
  if (!globalForYahoo.yahooFinance) {
    globalForYahoo.yahooFinance = new YahooFinance({
      suppressNotices: ["yahooSurvey", "ripHistorical"],
    });
  }
  return globalForYahoo.yahooFinance;
}
