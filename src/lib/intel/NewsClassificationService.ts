/** Topic buckets used for filtering and relevance. A headline may belong to several. */
export type NewsTopic = "gold" | "usd" | "fed" | "rates" | "geopolitics" | "growth" | "risk";

export const TOPIC_LABEL: Record<NewsTopic, string> = {
  gold: "Gold",
  usd: "US dollar",
  fed: "Federal Reserve",
  rates: "Inflation & rates",
  geopolitics: "Geopolitics",
  growth: "Jobs & growth",
  risk: "Risk sentiment",
};

const TOPICS: Record<NewsTopic, RegExp> = {
  gold: /\b(gold|bullion|xau|precious metals?)\b/i,
  usd: /\b(dollar|greenback|usd|dxy)\b/i,
  fed: /\b(fed|federal reserve|fomc|powell|warsh|waller|williams|jefferson|goolsbee|central bank)\b/i,
  rates: /\b(inflation|cpi|pce|ppi|interest rates?|rate (cut|hike|decision)s?|treasur(y|ies)|yields?|bonds?)\b/i,
  geopolitics: /\b(war|military|missiles?|strikes?|sanctions?|ceasefire|iran|israel|russia|ukraine|china|taiwan|hormuz|houthis?|geopolitic\w*|tariffs?)\b/i,
  growth: /\b(payrolls?|jobs report|jobless|unemployment|gdp|recession|retail sales|pmi|ism|shutdown)\b/i,
  risk: /\b(safe[- ]haven|risk[- ](off|on)|sell-?off|stocks|equities|nasdaq|s&p|dow|volatility)\b/i,
};

export function classifyTopics(text: string): NewsTopic[] {
  return (Object.keys(TOPICS) as NewsTopic[]).filter((t) => TOPICS[t].test(text));
}

export type NewsFilter = "all" | "gold" | "usd" | "fed" | "rates";

export const NEWS_FILTERS: { value: NewsFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "gold", label: "Gold" },
  { value: "usd", label: "USD" },
  { value: "fed", label: "Fed" },
  { value: "rates", label: "Inflation & rates" },
];

export function filterByTopic<T extends { topics: NewsTopic[] }>(items: T[], filter: NewsFilter): T[] {
  return filter === "all" ? items : items.filter((i) => i.topics.includes(filter));
}
