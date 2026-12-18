import { describe, expect, it } from "vitest";

import { pickBestRound } from "./pick-best-round";

const round = (
  name: string,
  fields: Partial<{
    contradictions: number;
    pages: number;
    rating: number;
    formatIssues: number;
  }> = {}
) => ({
  name,
  contradictions: 0,
  pages: 2,
  rating: 10,
  formatIssues: 0,
  ...fields,
});

describe("picking the round to keep", () => {
  it("keeps the latest of equals: it applied the reviews before it", () => {
    expect(
      pickBestRound([round("first"), round("second"), round("third")], 2)?.name
    ).toBe("third");
  });

  it("prefers fewer bullets off the format over a rating that saturated", () => {
    const rounds = [
      round("draft", { rating: 9, formatIssues: 2 }),
      round("unformatted", { formatIssues: 8 }),
      round("formatted", { rating: 9, formatIssues: 1 }),
    ];
    expect(pickBestRound(rounds, 2)?.name).toBe("formatted");
  });

  it("prefers fewer contradictions when every round has some", () => {
    const rounds = [
      round("three", { contradictions: 3, rating: 9 }),
      round("four", { contradictions: 4 }),
    ];
    expect(pickBestRound(rounds, 2)?.name).toBe("three");
  });

  it("still puts no contradiction and the page limit first", () => {
    const rounds = [
      round("clean but long", { pages: 3 }),
      round("contradicts", { formatIssues: 0, contradictions: 1 }),
      round("fits", { formatIssues: 4 }),
    ];
    expect(pickBestRound(rounds, 2)?.name).toBe("fits");
  });
});
