import type { Dictionary } from "./th";

/**
 * English dictionary (scaffolding). Must satisfy the `Dictionary` shape defined
 * by the default (Thai) locale, so missing keys fail type-checking.
 */
export const en: Dictionary = {
  "app.title": "Online Election System",
  "app.description":
    "Online voting system for the Bangkok Governor and Bangkok Metropolitan Council elections",
  "a11y.skipToContent": "Skip to main content",
  "nav.label": "Main menu",
  "nav.home": "Home",
  "landing.heading": "Welcome to the Online Election System",
  "landing.intro":
    "Vote conveniently, securely, and verifiably. The system meets WCAG 2.1 level AA accessibility standards.",
  "landing.cta.login": "Sign in to vote",
  "landing.cta.learnMore": "Learn more",
  "footer.copyright": "Bangkok Metropolitan Administration",
  "common.loading": "Loading...",
  "common.error": "Something went wrong",
  "common.retry": "Try again",
  "common.backToHome": "Back to home",
  "about.heading": "About the system",
  "about.intro":
    "The online election system is an additional channel alongside physical polling stations, increasing convenience, security, and transparency for the Bangkok Governor and Bangkok Metropolitan Council elections.",
  "about.body":
    "The system is built on strong security principles (end-to-end encryption, unlinkability, verifiability) and meets WCAG 2.1 level AA accessibility standards. Voting and identity-verification features will roll out in upcoming phases.",
  "login.heading": "Sign in",
  "login.comingSoon":
    "Digital ID (ThaiD / NDID) identity verification is under development and sign-in is not yet available.",
  "results.metaTitle": "Election results",
  "results.heading": "Election results",
  "results.intro":
    "Public real-time results for the Bangkok Governor and Bangkok Metropolitan Council, with verification data.",
  "results.pending.heading": "Results not announced yet",
  "results.pending.body":
    "Results for this election have not been announced yet. They will appear automatically once officially published.",
  "results.governor.heading": "Bangkok Governor results (ผู้ว่าฯ)",
  "results.council.heading": "Bangkok Metropolitan Council results (สก.) by district",
  "results.table.number": "No.",
  "results.table.candidate": "Candidate",
  "results.table.votes": "Votes",
  "results.candidate.fallback": "Candidate",
  "results.noVote": "No vote (abstained)",
  "results.turnout": "Turnout (total ballots cast)",
  "results.district": "District {code}",
  "results.publishedAt": "Published at",
  "results.lastUpdatedAt": "Last updated",
  "results.verification.heading": "Verification",
  "results.verification.merkleRoot": "Vote-log Merkle root",
  "results.live.connected": "Live",
  "results.live.connecting": "Connecting to live updates...",
  "results.live.offline": "Showing latest results (live updates disconnected)",
  "results.live.updated": "Results updated",
};
