/**
 * The round a review loop keeps (resume spec, "Review rounds"): the one
 * with fewer contradictions (none beats any); then one within the page limit
 * beats a longer one; then the one with fewer bullets off the method's
 * format; then the highest rating. Of equals, the latest wins:
 * it applied the review of the ones before it (a rating saturates at the
 * top while the editor still fixes bullets). A generation's rounds and a
 * parallel re-review's reviewers share it.
 */
export function pickBestRound<
  T extends {
    contradictions: number;
    pages: number;
    rating: number;
    // Bullets off the method's format, as the reviewer counted them.
    formatIssues?: number;
  },
>(candidates: T[], maxPages: number): T | null {
  const fits = (candidate: T) => candidate.pages <= maxPages;
  const issues = (candidate: T) => candidate.formatIssues ?? 0;
  return candidates.length > 0
    ? candidates.reduce((top, candidate) => {
        if (candidate.contradictions !== top.contradictions)
          return candidate.contradictions < top.contradictions
            ? candidate
            : top;
        if (fits(candidate) !== fits(top))
          return fits(candidate) ? candidate : top;
        if (issues(candidate) !== issues(top))
          return issues(candidate) < issues(top) ? candidate : top;
        return candidate.rating >= top.rating ? candidate : top;
      })
    : null;
}
