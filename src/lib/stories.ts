// Descriptions written by hand, by card id. A card's story is shown under
// "About this card" on its own page, and on the home page when it is featured,
// so the two always read the same.
export const STORIES: Record<string, string[]> = {
  "fin23-epf-p-033": [
  "Luffy's first-ever appearance: the artwork debuted in 1997 on the cover of Weekly Shonen Jump #34, the issue that launched One Piece. The card went only to finalists at the 2023 Championship Finals, where a Top 32 finish earned a two-card Finalist pack drawn from eleven textured cards, Luffy the most sought-after.",
  "It is the rarest of three English versions. PSA and Beckett have mislabeled many cheaper copies as this one, so no exact graded population exists. The estimated population is about 52, with sales reaching 120k for a PSA 10, 138k for a BGS 10 and 475k for a BGS Black Label: a true OPTCG grail alongside the Worlds winners.",
],
};

// The Pointer's story in three short points, for the Featured page.
export const POINTS: Record<string, [string, string][]> = {
  "fin23-epf-p-033": [
    ["The art", "Luffy's first-ever appearance: the artwork debuted in 1997 on the cover of Weekly Shonen Jump #34, the issue that launched One Piece."],
    ["How it was awarded", "Only to finalists at the 2023 Championship Finals. A Top 32 finish earned a two-card Finalist pack drawn from eleven textured cards."],
    ["Value and grading", "The rarest of three English versions, with an estimated population of about 52. Sales have reached 120k for a PSA 10 and 475k for a BGS Black Label. PSA and Beckett have mislabeled many cheaper copies as this one, so no exact graded population exists."],
  ],
};

// The few things to know about a card at a glance; the story above opens from "Read more".
export const HIGHLIGHTS: Record<string, string[]> = {
  "fin23-epf-p-033": [
    "Luffy's first-ever appearance: the 1997 Weekly Shonen Jump cover that launched One Piece.",
    "Given only to finalists at the 2023 Championship Finals.",
    "An estimated 52 copies, with a BGS Black Label selling for 475k.",
  ],
};
