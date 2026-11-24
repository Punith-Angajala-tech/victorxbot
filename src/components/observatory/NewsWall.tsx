import { useEffect, useState } from "react";
import { ExternalLink, Newspaper } from "lucide-react";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "@/components/ui/carousel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FreshnessBadge, ProvenanceBadge } from "@/components/vx/Badges";
import type { AnalyzedNews } from "@/lib/intel/FinancialNewsService";
import { TOPIC_LABEL } from "@/lib/intel/NewsClassificationService";
import type { Freshness } from "@/lib/intel/types";
import { formatIST } from "@/lib/session";

/** NewsPreviewService UI: auto-rotating Finnhub headline rail with an excerpt preview. */
export function NewsWall({ items, pending, error, freshness }: { items: AnalyzedNews[] | null; pending: boolean; error: string | null; freshness: Freshness }) {
  const [api, setApi] = useState<CarouselApi>();
  const [hold, setHold] = useState(false);
  const [selected, setSelected] = useState<AnalyzedNews | null>(null);

  useEffect(() => {
    if (!api || hold || selected) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => api.scrollNext(), 5_500);
    return () => window.clearInterval(timer);
  }, [api, hold, selected]);

  const list = items ?? [];
  return (
    <section aria-labelledby="news-wall-title" className="glass relative overflow-hidden p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="news-wall-title" className="flex items-center gap-2 font-display text-base font-semibold"><Newspaper className="size-4 text-primary" />Live news intelligence</h2>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">Finnhub <FreshnessBadge freshness={freshness} /></div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">News provider unavailable: {error}</p>
      ) : pending && list.length === 0 ? (
        <p className="text-sm text-muted-foreground">Loading headlines from Finnhub…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">Finnhub returned no relevant gold, dollar, Fed, inflation or rates headlines in the last 24 hours.</p>
      ) : (
        <div onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocusCapture={() => setHold(true)} onBlurCapture={() => setHold(false)}>
          <Carousel setApi={setApi} opts={{ loop: true, align: "start" }} className="px-1">
            <CarouselContent>
              {list.map((item) => (
                <CarouselItem key={item.id} className="basis-full sm:basis-1/2 xl:basis-1/3">
                  <button type="button" onClick={() => setSelected(item)} className="group flex h-full w-full flex-col rounded-2xl border border-border bg-background/50 p-4 text-left transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <div className="flex flex-wrap gap-1">
                      {item.topics.slice(0, 2).map((t) => <span key={t} className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">{TOPIC_LABEL[t]}</span>)}
                    </div>
                    <p className="mt-3 line-clamp-3 text-sm font-semibold leading-snug group-hover:text-foreground">{item.headline}</p>
                    {item.summary && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{item.summary}</p>}
                    <p className="num mt-auto pt-3 text-[10px] text-muted-foreground">{item.source} · {formatIST(item.publishedAt, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} IST</p>
                  </button>
                </CarouselItem>
              ))}
            </CarouselContent>
            <CarouselPrevious className="-left-2 top-1/2" />
            <CarouselNext className="-right-2 top-1/2" />
          </Carousel>
          <p className="mt-3 text-[10px] text-muted-foreground">Auto-rotates; pauses on hover or focus. Provider images are not supplied, so none are shown.</p>
        </div>
      )}
      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="leading-snug">{selected.headline}</DialogTitle>
                <DialogDescription className="num">{selected.source} · {formatIST(selected.publishedAt, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} IST</DialogDescription>
              </DialogHeader>
              <p className="text-sm leading-relaxed text-muted-foreground">{selected.summary || "The provider supplied no excerpt for this headline."}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <ProvenanceBadge provenance={selected.provenance} />
                {selected.topics.map((t) => <span key={t} className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">{TOPIC_LABEL[t]}</span>)}
              </div>
              <p className="text-[11px] text-muted-foreground">Excerpt via Finnhub. Full article belongs to {selected.source}.</p>
              {selected.url && (
                <a href={selected.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                  Read the original article <ExternalLink className="size-3.5" />
                </a>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
