/** Storage boundary for research data. Browser storage today; a database-backed store can replace it. */
export interface ResearchStore {
  load<T>(key: string): T | null;
  save(key: string, value: unknown): void;
}

export function memoryStore(): ResearchStore {
  const m = new Map<string, string>();
  return {
    load: <T,>(k: string) => {
      const v = m.get(k);
      return v ? (JSON.parse(v) as T) : null;
    },
    save: (k, v) => void m.set(k, JSON.stringify(v)),
  };
}

export function browserStore(prefix = "victorx.research."): ResearchStore {
  const ls = typeof window !== "undefined" ? window.localStorage : null;
  return {
    load: <T,>(k: string) => {
      try {
        const v = ls?.getItem(prefix + k);
        return v ? (JSON.parse(v) as T) : null;
      } catch {
        return null;
      }
    },
    save: (k, v) => {
      try {
        ls?.setItem(prefix + k, JSON.stringify(v));
      } catch (e) {
        console.error("Research storage full or unavailable", e);
        throw new Error("Browser storage is full — delete older experiments and retry.");
      }
    },
  };
}
