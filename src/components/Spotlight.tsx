import * as React from "react";
import { Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";

export type SpotCard = { id: string; href: string; image: string; name: string; number: string; kicker: string; title: string; lore: string; /** the story as short labelled points, shown in place of the paragraph */ points?: [string, string][]; pop: string };

/** The featured card and its story. Shuffle swaps in another featured card at random. */
export default function Spotlight({ pool }: { pool: SpotCard[] }) {
  const [index, setIndex] = React.useState(0);
  const card = pool[index];
  const counted = /\d/.test(card.pop);
  const shuffle = () => {
    if (pool.length < 2) return;
    let next = index;
    while (next === index) next = Math.floor(Math.random() * pool.length);
    // Swap the words and the picture together, once the picture is ready.
    const img = new Image();
    img.src = "/" + pool[next].image;
    const apply = () => setIndex(next);
    (img.decode ? img.decode() : Promise.reject()).then(apply, apply);
  };
  return (
    <section className="relative mt-6 grid items-center gap-6 overflow-hidden rounded-[20px] border border-border bg-[radial-gradient(90%_120%_at_100%_0%,#1d1d1d,#111_60%)] p-6 sm:grid-cols-[220px_1fr] sm:gap-9 sm:p-8">
      <a href={card.href} className="mx-auto block w-[200px] sm:w-full" aria-label={`${card.name} ${card.number}`}>
        <img src={"/" + card.image} alt={`${card.name} ${card.number}`} width={220} height={307} className="h-auto w-full rounded-[5%/3.6%] shadow-[0_20px_40px_rgba(0,0,0,.6)]" />
      </a>
      <div className="flex min-h-[300px] flex-col">
        <span className="label-caps">{card.kicker || "Featured"}</span>
        <h2 className="mb-2 mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[34px]">{card.title}</h2>
        {card.points ? (
          <dl className="max-w-[70ch] space-y-2.5">
            {card.points.map(([label, text]) => (
              <div key={label}><dt className="text-[13px] font-semibold text-foreground">{label}</dt><dd className="text-[14.5px] leading-relaxed text-muted-foreground">{text}</dd></div>
            ))}
          </dl>
        ) : card.lore && <p className="max-w-[70ch] text-[14.5px] leading-relaxed text-muted-foreground">{card.lore}</p>}
        <div className="mt-5">
          <div className={"num font-semibold leading-none tracking-[-0.04em] " + (counted ? "text-[40px]" : "text-[22px] text-muted-foreground")}>{counted ? card.pop : "Unpublished"}</div>
          <small className="mt-1.5 block text-xs text-subtle">
            <span className="num">{card.number}</span> · {counted ? (card.pop.includes("≈") ? "documented copies (estimate)" : "documented copies") : "no published print run"} · <a href={card.href} className="underline underline-offset-4 hover:text-foreground">open the card for the full count</a>
          </small>
        </div>
        <div className="mt-auto flex items-center gap-3 pt-6">
          <Button onClick={shuffle} className="rounded-full"><Shuffle /> Shuffle</Button>
          <span className="text-[13px] text-subtle">Spotlight a random featured card</span>
        </div>
      </div>
    </section>
  );
}
